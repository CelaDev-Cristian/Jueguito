/* Camino a Celaque — conecta con el backend (Backend_Camino_a_Celaque). El juego
   necesita esta conexión para jugar y guardar datos: sin servidor, se bloquea con
   el diálogo "Sin conexión" (ver #sin-conexion en index.html) hasta que vuelva.
   La única excepción es el nombre de pruebas (modoPruebas, en mapa.js), que no
   depende del servidor. Ver juego/LEEME.md y Backend_Camino_a_Celaque/README.md. */
"use strict";

// Cambiar esta URL al desplegar el backend en otro lado (y el connect-src del
// Content-Security-Policy en index.html, que debe permitir esta misma dirección).
const API_BASE = "http://127.0.0.1:8000";

// Debe ser igual al API_KEY del .env del backend (app/seguridad.py). Al estar
// en un archivo público, cualquiera con DevTools puede leerla: no reemplaza un
// login, solo evita que alguien entre a la API solo tecleando la URL en el navegador.
const API_KEY = "IX2nNdg1O7auAxIMdGZpN6IJ5UWYqeKGa0JGO92cTck";

const CLAVE_JUGADOR_API = "camino-a-celaque:jugador-api";
const CLAVE_COLA_INTENTOS = "camino-a-celaque:cola-intentos";
const ESPERA_API_MS = 8000; // si el servidor no contesta en este tiempo, cuenta como "sin conexión"

// Una página https no puede hablar con una API http (el navegador lo bloquea
// como contenido mixto y el juego quedaría para siempre en "Sin conexión").
if (location.protocol === "https:" && API_BASE.startsWith("http:")) {
	console.error(`API_BASE (${API_BASE}) es http y el juego se sirve por https: el navegador va a bloquear cada pedido.`);
}

let jugadorAPI = null; // { id, correo }, una vez que el servidor lo confirma
let catalogoAPI = null; // Map "Mundo|enunciado" -> { id, respuestas: [{id, orden}, ...] }
let catalogoPersonajes = new Map(); // Map id (tbl_personaje) -> { id, nombre, dialogos: [texto, ...] }
let catalogoPreguntas = new Map(); // Map id (tbl_pregunta) -> { id, enunciado, explicacion, respuestas: [{orden, texto, es_correcta, posicion_correcta}, ...] }
let catalogoPlaticas = new Map(); // Map "Mundo|tema" -> { tema, globos: [texto, ...], lineas: [texto, ...] }
let catalogoCargando = null;
let conexionAPI = true; // se corrige con la primera verificarSalud()
let mundoPendiente = -1; // mundo que se quiso abrir sin conexión, para retomarlo al reconectar

function leerJugadorAPI() {
	try {
		return JSON.parse(localStorage.getItem(CLAVE_JUGADOR_API) || "null");
	} catch (e) {
		return null;
	}
}

function guardarJugadorAPI(j) {
	jugadorAPI = j;
	try {
		localStorage.setItem(CLAVE_JUGADOR_API, JSON.stringify(j));
	} catch (e) {
		/* sin almacenamiento */
	}
}

// "Empezar de cero": que la siguiente persona no quede con la llave ni el
// correo de la anterior en este navegador (sus intentos pendientes sí se
// envían a su nombre, porque cada uno guarda su dueño).
function olvidarJugadorAPI() {
	jugadorAPI = null;
	try {
		localStorage.removeItem(CLAVE_JUGADOR_API);
	} catch (e) {
		/* sin almacenamiento */
	}
}

const correoNormal = (c) => String(c || "").trim().toLowerCase();

// ---------- Diálogo "Sin conexión" ----------
function mostrarSinConexion() {
	if (!ui.sinConexion.hidden) return;
	ui.sinConexion.hidden = false;
	ui.sinConexionReintentar.focus();
}

function ocultarSinConexion() {
	if (ui.sinConexion.hidden) return;
	ui.sinConexion.hidden = true;
}

function marcarConectado() {
	conexionAPI = true;
	ocultarSinConexion();
	vaciarColaIntentos();
}

function marcarDesconectado() {
	conexionAPI = false;
	// El nombre de pruebas juega sin servidor: no se le bloquea el juego.
	if (!modoPruebas()) mostrarSinConexion();
}

// fetch con seguimiento de conexión: una respuesta (aunque sea 4xx, como un
// correo mal escrito) cuenta como "conectado"; solo la falta de red, un
// servidor que no contesta en ESPERA_API_MS o un error del propio servidor
// (5xx) cuentan como "sin conexión".
async function llamarAPI(url, opciones = {}, marcarSiResponde = true) {
	let resp;
	const corte = new AbortController();
	const reloj = setTimeout(() => corte.abort(), ESPERA_API_MS);
	try {
		resp = await fetch(url, {
			...opciones,
			headers: API_KEY ? { ...(opciones.headers || {}), "X-API-Key": API_KEY } : opciones.headers,
			signal: corte.signal,
		});
	} catch (e) {
		marcarDesconectado();
		return null;
	} finally {
		clearTimeout(reloj);
	}
	if (resp.status >= 500) marcarDesconectado();
	else if (marcarSiResponde) marcarConectado();
	return resp;
}

// Llena el <select> oculto de departamento (index.html) y la lista visible
// (botón + <ul>, ver controles.js) con lo que traiga el servidor. Si falla
// (sin conexión), se quedan vacíos: faltaDepartamento() (mapa.js) sigue
// exigiendo que elija uno antes de jugar.
async function cargarDepartamentosAPI() {
	const resp = await llamarAPI(`${API_BASE}/departamentos`, {}, false);
	const lista = resp && resp.ok ? await resp.json().catch(() => null) : null;
	if (!lista) return;
	for (const d of lista) {
		const opcion = document.createElement("option");
		opcion.value = d.id;
		opcion.textContent = d.nombre;
		ui.departamentoJugador.appendChild(opcion);

		const item = document.createElement("li");
		item.dataset.valor = d.id;
		item.textContent = d.nombre;
		item.setAttribute("role", "option");
		ui.departamentoLista.appendChild(item);
	}
	// Si ya había un departamento guardado (progreso de antes de que
	// cargaran las opciones), aplicarlo ahora que ya existen.
	if (departamentoId) ui.departamentoJugador.value = departamentoId;
	sincronizarBotonDepartamento();
}

// Refleja en el botón visible (y en qué <li> se marca como elegido) el valor
// actual del <select> oculto. Se llama cada vez que ese valor cambia desde
// cualquier lado: clic en la lista (controles.js), progreso restaurado o
// borrado (mapa.js), o al terminar de cargar las opciones (arriba).
function sincronizarBotonDepartamento() {
	const valor = ui.departamentoJugador.value;
	const opcion = ui.departamentoJugador.querySelector(`option[value="${valor}"]`);
	ui.departamentoBoton.textContent = valor && opcion ? opcion.textContent : "Elige tu departamento";
	for (const li of ui.departamentoLista.children) {
		li.classList.toggle("seleccionado", li.dataset.valor === valor);
	}
}

// Pregunta al servidor si está disponible. Se llama al cargar la página, cada
// pocos segundos mientras tanto, y al tocar "Reintentar".
async function verificarSalud() {
	// No marca "conectado" hasta saber que también responde la base (si no, el
	// diálogo se cierra y se vuelve a abrir: parpadea).
	const resp = await llamarAPI(`${API_BASE}/salud`, {}, false);
	const datos = resp && resp.ok ? await resp.json().catch(() => null) : null;
	if (!datos || datos.bd !== "ok") {
		marcarDesconectado();
		return false;
	}
	marcarConectado();
	return true;
}

// Crea (o recupera) al jugador en el servidor a partir de su correo. Devuelve
// true si quedó listo para jugar (o si es el nombre de pruebas, que no
// depende del servidor).
let jugadorCreando = null; // si ya hay un POST /jugadores en vuelo, lo reusa en vez de mandar
// otro: el blur del campo de correo y el botón "Iniciar juego" pueden
// llamar a crearJugadorAPI() casi al mismo tiempo, y dos POST con el mismo
// correo chocan con la restricción única en el servidor (ver UQ_jugador_correo).
async function crearJugadorAPI() {
	if (modoPruebas()) return true;
	if (!correoJugador) return false;
	const guardado = leerJugadorAPI();
	// Si ya eligió departamento y el que tenía guardado no lo tiene (o es
	// otro), hay que volver a mandarlo: si no, se queda con el de la caché
	// y el backfill del servidor (ver /jugadores) nunca llega a correr.
	const departamentoPendiente = departamentoId && Number(departamentoId) !== guardado?.departamento_id;
	if (guardado && guardado.correo === correoJugador && !departamentoPendiente) {
		jugadorAPI = guardado;
		marcarConectado();
		return true;
	}
	if (jugadorCreando) return jugadorCreando;
	jugadorCreando = (async () => {
		const resp = await llamarAPI(`${API_BASE}/jugadores`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				correo: correoJugador,
				nombre: nombreJugador || "Sin nombre",
				departamento_id: departamentoId ? Number(departamentoId) : null,
			}),
		});
		if (!resp || !resp.ok) return false; // sin conexión, o correo rechazado por el servidor
		const datos = await resp.json();
		guardarJugadorAPI(datos);
		// El correo ya existía con un departamento puesto (otro navegador, o
		// esta sesión no lo tenía guardado): usar el del servidor, que es el
		// que de verdad manda, para que el filtro de pláticas (sincronizarPlaticas)
		// lo tome en cuenta sin que el jugador lo vuelva a elegir aquí.
		if (datos.departamento_id != null && String(datos.departamento_id) !== departamentoId) {
			departamentoId = String(datos.departamento_id);
			ui.departamentoJugador.value = departamentoId;
			sincronizarBotonDepartamento();
			guardarProgreso();
			sincronizarPlaticas();
		}
		return true;
	})();
	try {
		return await jugadorCreando;
	} finally {
		jugadorCreando = null;
	}
}

// Trae una sola vez el catálogo (ids de preguntas/respuestas) y arma un mapa
// por "Mundo|enunciado", para traducir lo que el jugador contestó a sus ids.
function cargarCatalogoAPI() {
	if (catalogoAPI) return Promise.resolve(catalogoAPI);
	if (catalogoCargando) return catalogoCargando;
	catalogoCargando = llamarAPI(`${API_BASE}/catalogo`)
		.then((resp) => (resp && resp.ok ? resp.json() : null))
		.then((mundos) => {
			if (!mundos) return null;
			const mapa = new Map();
			for (const m of mundos) {
				for (const p of m.preguntas) {
					mapa.set(`${m.nombre}|${p.enunciado}`, p);
					catalogoPreguntas.set(p.id, p);
				}
				for (const per of m.personajes || []) catalogoPersonajes.set(per.id, per);
				for (const pl of m.platicas || []) catalogoPlaticas.set(`${m.nombre}|${pl.tema}`, pl);
			}
			catalogoAPI = mapa;
			return mapa;
		})
		.catch(() => null)
		.finally(() => {
			catalogoCargando = null;
		});
	return catalogoCargando;
}

// Reemplaza nombre y diálogo de un NPC ya creado (visual/posición se quedan
// como están en el archivo del mundo) con lo que diga tbl_personaje/tbl_dialogo,
// por su id.
function sincronizarPersonaje(npc) {
	if (npc.id == null) return;
	cargarCatalogoAPI().then(() => {
		const p = catalogoPersonajes.get(npc.id);
		if (!p) return;
		npc.nombre = p.nombre;
		if (p.dialogos && p.dialogos.length) npc.dialogo = p.dialogos;
	});
}

// Los enemigos de la Cueva (mundos/talento/cueva.js) no tienen diálogo, solo
// un nombre visible: su "id" ya es el de su pregunta, así que llevan
// "personajeId" aparte para esto (tbl_personaje.id).
function sincronizarNombreEnemigo(en) {
	if (en.personajeId == null) return;
	cargarCatalogoAPI().then(() => {
		const p = catalogoPersonajes.get(en.personajeId);
		if (p && p.nombre) en.nombre = p.nombre;
	});
}

// Reemplaza los globos y las líneas de una plática ya creada (mundo.js →
// oficina.platicas) con lo que diga tbl_platica/tbl_platica_globo/tbl_platica_linea,
// por mundo + tema, y regresa su entrada del catálogo (o null si no está
// confirmada en la base, y entonces se queda con su texto fijo, a diferencia
// de personajes/preguntas, que sí tienen id propio).
function aplicarPlatica(nombreMundo, p) {
	const c = catalogoPlaticas.get(`${nombreMundo}|${p.tema}`);
	if (!c || !c.globos.length || !c.lineas.length) return c || null;
	p.globos = c.globos;
	p.lineas = c.lineas;
	return c;
}

// true si la plática debe mostrarse al jugador actual: sin restricción (o
// sin departamento elegido todavía) se muestra a todos; con
// departamento_ids_bloqueados, se le oculta solo a quien eligió uno de esos.
function platicaVisible(c) {
	if (!c || !c.departamento_ids_bloqueados || !c.departamento_ids_bloqueados.length) return true;
	if (!departamentoId) return true;
	return !c.departamento_ids_bloqueados.includes(Number(departamentoId));
}

// Pláticas de grupo (hoy solo Cafetería: modulos[].oficina.platicas). La base
// es siempre la lista cruda del archivo del mundo (MODULOS_DATOS), no
// m.oficina.platicas: esa recién existe una vez que se visita la Cafetería
// (gruposFondo, cafeteria.js la arma ahí), y para entonces este filtro ya
// tiene que haber corrido, si no, se muestran todas sin filtrar. En cada
// llamada recalcula oficina.platicas filtrando desde esa lista original (sin
// recortarla para siempre) para poder "revelar" pláticas si el jugador
// cambia de departamento después. Corre al terminar de cargar la página y de
// nuevo cuando cambia el departamento (ver controles.js).
function sincronizarPlaticas() {
	cargarCatalogoAPI().then(() => {
		for (const m of modulos) {
			// Talento (el camino) no tiene "oficina" en sus datos crudos.
			const base = (MODULOS_DATOS[m.indice].oficina || {}).platicas;
			if (!base || !base.length) continue;
			if (!m.oficina._platicasBase) m.oficina._platicasBase = base.slice();
			m.oficina.platicas = m.oficina._platicasBase.filter((p) => platicaVisible(aplicarPlatica(m.nombre, p)));
		}
	});
}

// npcs: la gente del camino de Talento (juego/camino/npcs-y-andamios.js).
// modulos: los otros 6 mundos (juego/oficina/modulos.js). Cada uno tiene su
// anfitrión/compañeros en oficina.companeros, y el de la Cafetería además su
// dj en djNpc. enemigos: los 5 antivalores de la Cueva. Corre al terminar de
// cargar la página (ver el final del archivo).
function sincronizarPersonajes() {
	const lista = [...npcs];
	for (const m of modulos) {
		lista.push(...m.oficina.companeros);
		if (m.djNpc) lista.push(m.djNpc);
	}
	lista.forEach(sincronizarPersonaje);
	enemigos.forEach(sincronizarNombreEnemigo);
	// El nombre de pruebas no depende del servidor: ahí sí se usa el diálogo
	// fijo del archivo. Fuera de pruebas, un personaje sin confirmar en la
	// base no muestra su diálogo fijo (mundos/LEEME.md): se reemplaza por un
	// saludo genérico en vez de quedarse con el texto estático.
	if (modoPruebas()) return;
	cargarCatalogoAPI().then((catalogo) => {
		if (!catalogo) return; // sin conexión: "Sin conexión" ya bloquea el juego
		for (const npc of lista) {
			const p = npc.id != null ? catalogoPersonajes.get(npc.id) : null;
			if (p && p.dialogos && p.dialogos.length) continue; // confirmado en la base
			console.warn("Diálogo sin confirmar en la base, se reemplaza por uno genérico:", npc.nombre);
			npc.dialogo = [`¡Hola! Soy ${npc.nombre}.`];
		}
		for (const en of enemigos) {
			if (en.personajeId == null) continue;
			const p = catalogoPersonajes.get(en.personajeId);
			if (p && p.nombre) continue; // confirmado en la base
			console.warn("Nombre de enemigo sin confirmar en la base, se reemplaza por uno genérico:", en.nombre);
			en.nombre = "Riesgo desconocido";
		}
	});
}

// Una pregunta solo cuenta como confirmada en la base si trae lo necesario
// para reemplazar por completo el texto fijo: en las de ordenar, todas sus
// respuestas con una posición correcta válida; en las demás, alguna marcada
// como correcta. Usado tanto para sincronizar como para filtrar huérfanas.
function catalogoPreguntaCompleta(p, c) {
	if (!c || !c.respuestas || !c.respuestas.length) return false;
	const ordenadas = [...c.respuestas].sort((a, b) => a.orden - b.orden);
	if (p.orden) return ordenadas.every((r) => r.posicion_correcta >= 1 && r.posicion_correcta <= ordenadas.length);
	return ordenadas.some((r) => r.es_correcta);
}

// Reemplaza el enunciado, la explicación, el texto de las opciones (o el
// texto y el orden correcto, en las de ordenar) y cuál es la correcta de
// una pregunta ya creada, con lo que diga tbl_pregunta/tbl_respuesta, por su id.
function sincronizarPregunta(p) {
	if (!p || p.id == null || (!p.opciones && !p.orden)) return;
	cargarCatalogoAPI().then(() => {
		const c = catalogoPreguntas.get(p.id);
		if (!catalogoPreguntaCompleta(p, c)) return;
		const ordenadas = [...c.respuestas].sort((a, b) => a.orden - b.orden);
		p.pregunta = c.enunciado;
		if (c.explicacion) p.explicacion = c.explicacion;
		if (p.orden) {
			const nuevo = new Array(ordenadas.length);
			ordenadas.forEach((r) => (nuevo[r.posicion_correcta - 1] = r.texto));
			p.orden = nuevo;
		} else {
			p.opciones = ordenadas.map((r) => r.texto);
			p.correcta = ordenadas.findIndex((r) => r.es_correcta);
		}
	});
}

// Preguntas de los 7 mundos: la Cueva de Talento (enemigos), las de ordenar
// y las del jefe de cada obra (modulos[].oficina.enemigos), las de la torre
// de nubes de Plataformas (modulos[].mision.etapas) y las de computadora
// (modulos[].preguntas). Corre al terminar de cargar la página.
function sincronizarPreguntas() {
	const listas = [];
	enemigos.forEach((en) => listas.push(en));
	for (const m of modulos) {
		listas.push(m);
		if (m.oficina.enemigos) m.oficina.enemigos.forEach((en) => listas.push(en));
		if (m.mision && m.mision.etapas) m.mision.etapas.forEach((e) => listas.push(e));
	}
	listas.forEach((dueno) => (dueno.preguntas || []).forEach(sincronizarPregunta));
	// El nombre de pruebas no depende del servidor: ahí sí se juega con el
	// texto fijo del archivo. Fuera de pruebas, una pregunta sin confirmar en
	// la base no se puede guardar ni verificar: no se muestra (mundos/LEEME.md).
	if (modoPruebas()) return;
	cargarCatalogoAPI().then((catalogo) => {
		if (!catalogo) return; // sin conexión: "Sin conexión" ya bloquea el juego
		for (const dueno of listas) {
			const antes = dueno.preguntas || [];
			const confirmadas = antes.filter((p) => p.id != null && catalogoPreguntaCompleta(p, catalogoPreguntas.get(p.id)));
			if (confirmadas.length !== antes.length) {
				antes.filter((p) => !confirmadas.includes(p)).forEach((p) => console.warn("Pregunta sin confirmar en la base, no se muestra:", p.pregunta));
				dueno.preguntas = confirmadas;
			}
		}
	});
}

function leerColaIntentos() {
	try {
		return JSON.parse(localStorage.getItem(CLAVE_COLA_INTENTOS) || "[]");
	} catch (e) {
		return [];
	}
}

function guardarColaIntentos(cola) {
	try {
		localStorage.setItem(CLAVE_COLA_INTENTOS, JSON.stringify(cola.slice(-200))); // no crece sin límite
	} catch (e) {
		/* sin almacenamiento */
	}
}

function encolarIntento(intento) {
	const cola = leerColaIntentos();
	cola.push(intento);
	guardarColaIntentos(cola);
}

// Respuestas que vale la pena reintentar más tarde: sin red, el servidor no
// contestó a tiempo (408), pidió calma (429) o falló él mismo (5xx). Las demás
// (403, 404, 413, 422...) no se arreglan reintentando: se descartan.
const reintentable = (resp) => !resp || resp.status === 408 || resp.status === 429 || resp.status >= 500;

// Intenta enviar un intento ya resuelto contra el catálogo; si algo falla (sin
// conexión, catálogo todavía no cargado, pregunta no encontrada), lo encola.
// Cada intento lleva su dueño (correo y, si ya lo tenía, su jugador con la
// llave): así nunca se envía a nombre de otra persona que use el mismo navegador.
async function enviarUnIntento(intento, reintento = false) {
	const correoActual = correoNormal(correoJugador);
	if (!intento.correo) intento.correo = correoActual; // intentos encolados antes de este cambio
	let dueno = intento.jugador;
	if (!dueno && jugadorAPI && intento.correo === jugadorAPI.correo) dueno = jugadorAPI;
	if (!dueno && intento.correo !== correoActual) return; // de otra persona y sin su llave: no se puede atribuir
	const catalogo = await cargarCatalogoAPI();
	if (!dueno || !catalogo) {
		encolarIntento(intento); // todavía sin jugador o sin catálogo: se envía al reconectar
		return;
	}
	const p = catalogo.get(`${intento.mundo}|${intento.enunciado}`);
	const seleccion = p ? intento.indices.map((i) => (p.respuestas.find((r) => r.orden === i + 1) || {}).id).filter(Boolean) : [];
	if (!p || seleccion.length !== intento.indices.length) {
		// La pregunta no está en la base (no tiene id en mundos/*.js) o sus opciones no
		// coinciden: reintentar no lo arregla y solo llenaría la cola. Ver mundos/LEEME.md.
		console.warn("Respuesta sin pareja en la base, no se guarda:", intento.enunciado);
		return;
	}
	const resp = await llamarAPI(`${API_BASE}/intentos`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ jugador_id: dueno.id, pregunta_id: p.id, seleccion, origen: intento.origen }),
	});
	if (resp && resp.ok) return;
	const esDelActual = intento.correo === correoActual;
	if (resp && resp.status === 401 && !reintento && esDelActual) {
		// La llave ya no vale (el servidor cambió su SECRET_KEY): se pide otra y se reenvía una vez.
		olvidarJugadorAPI();
		if (await crearJugadorAPI()) return enviarUnIntento({ ...intento, jugador: null }, true);
	}
	// Lo del jugador actual se reencola sin llave (toma la vigente al reenviarse);
	// lo de otra persona conserva la suya.
	if (reintentable(resp) || resp.status === 401) encolarIntento({ ...intento, jugador: esDelActual ? null : dueno });
	else console.warn(`Intento descartado (${resp.status}):`, intento.enunciado);
}

let vaciandoCola = false;
async function vaciarColaIntentos() {
	if (vaciandoCola || !jugadorAPI) return;
	vaciandoCola = true;
	try {
		const cola = leerColaIntentos();
		if (!cola.length) return;
		guardarColaIntentos([]); // se vacía ya: lo que vuelva a fallar se vuelve a encolar
		for (const intento of cola) await enviarUnIntento(intento);
	} finally {
		vaciandoCola = false;
	}
}

// Punto de entrada único, llamado junto a cada anotarPregunta() de una respuesta
// YA contestada (no cuando la pregunta solo se muestra). indices: la posición
// (o posiciones, en las de ordenar) elegida, en base 0, en el mismo orden que
// trae mundo.js (p.opciones o p.orden).
function enviarIntentoJuego(mundo, enunciado, indices, origen = "mundo") {
	if (modoPruebas() || !correoJugador) return;
	const correo = correoNormal(correoJugador);
	const jugador = jugadorAPI && jugadorAPI.correo === correo ? jugadorAPI : null;
	enviarUnIntento({ mundo, enunciado, indices, origen, correo, jugador });
}

// Si el backend vuelve a responder (y, si hacía falta, el jugador quedó
// registrado), retoma el mundo que se había quedado esperando conexión.
async function reintentarConexion() {
	const conectado = await verificarSalud();
	if (!conectado) return;
	if (correoJugador && !jugadorAPI) {
		const listo = await crearJugadorAPI();
		if (!listo) return;
	}
	if (mundoPendiente >= 0) {
		const i = mundoPendiente;
		mundoPendiente = -1;
		elegirMundo(i);
	}
}

// Validación mínima: no manda nada hasta que el correo tenga forma de correo.
const pareceCorreo = (c) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c);

// Todo lo que habla con el servidor arranca cuando ya cargaron todos los
// scripts (DOMContentLoaded): así ninguna respuesta llega antes de que existan
// mapa.js (modoPruebas) y el progreso guardado. Después la salud se revisa
// cada 15 s, para notar si el servidor se cae a mitad de partida (el diálogo
// "Sin conexión" bloquea todo).
document.addEventListener("DOMContentLoaded", () => {
	sincronizarPersonajes();
	sincronizarPreguntas();
	sincronizarPlaticas();
	cargarDepartamentosAPI();
	verificarSalud();
	setInterval(verificarSalud, 15000);
});
