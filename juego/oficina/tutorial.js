/* Camino a Celaque — el tutorial de botones (mundo.js → tutorial; hoy, la Cafetería). Ver juego/LEEME.md. */
"use strict";

// ---------- Tutorial ----------
// El mundo con "tutorial" es la primera parada del mapa: hasta completarlo,
// el Mundo 1 tiene candado (mapa.js → anteriorDe). Adentro, una guía arriba
// enseña un botón a la vez: qué hace y para qué sirve en los mundos. En el
// celular late el botón del paso; con teclado, su fila se marca en la
// cajita de teclas. Un paso se cumple haciéndolo, no leyéndolo. El último
// es llegar a la barra: el café completa el tutorial (cafeteria.js →
// beberCafe) y la tarjeta final lleva al mapa, donde se abre el Mundo 1.
// La barista no sirve antes de terminar los pasos (tutorialFrenaCafe).

// Cuánto hay que hacer de cada acción para que cuente
const TUTORIAL = {
	caminar: 220, // px recorridos desde que empieza el paso (hacia cualquier lado)
	correr: 320, // px recorridos corriendo
	agachar: 0.35, // segundos agachado
	saltoLejos: 600, // si el próximo mueble queda más lejos que esto, cuenta cualquier salto
	pausa: 1.1, // segundos que se ve el ✓ antes del paso siguiente
	avisoBarra: 3, // segundos entre un "Primero termina la guía" y otro, frente a la barra
};
// Con qué se hace cada acción: las teclas (las de controles.js) y los
// botones de la pantalla (index.html → #controles-tactiles), que laten
// durante su paso. En el celular se muestran con lo que dice cada botón.
const ACCIONES_TUTORIAL = {
	caminar: { teclas: ["←", "→"], botones: ["btn-izq", "btn-der"] },
	saltar: { teclas: ["Espacio", "↑"], botones: ["btn-saltar"] },
	agachar: { teclas: ["↓"], botones: ["btn-agachar"] },
	correr: { teclas: ["Q", "→"], botones: ["btn-correr", "btn-der"] },
	hablar: { teclas: ["E"], botones: ["btn-hablar"] },
	cafe: { teclas: ["→"], botones: ["btn-der"] },
};
const BOTONES_GUIA = [...new Set(Object.values(ACCIONES_TUTORIAL).flatMap((a) => a.botones))];

const uiGuia = {
	caja: $("tutorial"),
	paso: $("tutorial-paso"),
	titulo: $("tutorial-titulo"),
	teclas: $("tutorial-teclas"),
	texto: $("tutorial-texto"),
	fin: $("tutorial-fin"),
	finTitulo: $("tutorial-fin-titulo"),
	finTexto: $("tutorial-fin-texto"),
	finLista: $("tutorial-fin-lista"),
	irMapa: $("tutorial-mapa"),
	seguir: $("tutorial-seguir"),
};

// Lo que va del tutorial en esta visita (m = null: no hay guía)
const guia = {
	m: null,
	paso: 0,
	hecho: -1, // segundos con el ✓ del paso (-1 = todavía no se cumple)
	desdeX: 0, // dónde estaba el héroe al empezar el paso
	ultimoX: 0, // dónde estaba en el cuadro anterior (para medir lo que corre)
	cuenta: 0, // lo que lleva el paso: px corriendo o segundos agachado
	meta: null, // el mueble que hay que saltar
	enDialogo: false, // ya abrió una plática (paso "hablar")
	fin: false, // se ve la tarjeta final
	avisoBarra: -Infinity, // cuándo se avisó la última vez frente a la barra (tiempo)
};

// El mundo del tutorial (o null) y si todavía cierra el Mundo 1. Quien ya
// completó algún mundo (jugó antes de que existiera) no queda bloqueado.
const moduloTutorial = () => modulos.find((m) => m.tutorial) || null;
function tutorialPendiente() {
	const t = moduloTutorial();
	return !!t && !t.completo && !modulos.some((m) => !m.extra && m.completo);
}
const pasosTutorial = (m) => (m && m.tutorial && m.tutorial.pasos) || [];
const pasoGuia = () => pasosTutorial(guia.m)[guia.paso] || null;
const guiaActiva = () => !!guia.m && guia.m === oficinaActual && !guia.fin;
const etiquetaTutorial = (m) => (m.tutorial && m.tutorial.etiqueta) || "Tutorial";

// Al entrar al mundo (selector.js → iniciarOficina): la guía sale mientras
// no esté completo (con el nombre de pruebas, siempre). Devuelve si salió.
function empezarTutorial(m) {
	ocultarGuia();
	if (!pasosTutorial(m).length || (m.completo && !modoPruebas())) return false;
	Object.assign(guia, { m, paso: 0, fin: false, avisoBarra: -Infinity });
	mostrarPasoGuia();
	return true;
}

// La guía de arriba, a la vista o no (en pantallas angostas toma el lugar del HUD: style.css)
function verCajaGuia(ver) {
	uiGuia.caja.hidden = !ver;
	document.body.classList.toggle("con-tutorial", ver);
}

function ocultarGuia() {
	guia.m = null;
	guia.fin = false;
	verCajaGuia(false);
	if (!uiGuia.fin.hidden) {
		uiGuia.fin.hidden = true;
		document.body.classList.remove("con-dialogo");
	}
	marcarBotonesGuia(null);
}

// Late el botón del paso (celular) y se marca su fila en la cajita de teclas
function marcarBotonesGuia(accion) {
	const datos = ACCIONES_TUTORIAL[accion];
	for (const id of BOTONES_GUIA) $(id).classList.toggle("guia", !!datos && datos.botones.includes(id));
	for (const fila of $("ayuda-teclas").querySelectorAll("[data-accion]")) fila.classList.toggle("guia", fila.dataset.accion === accion);
}

// Lo que se muestra para hacer la acción: en el celular, lo que dicen los
// botones de la pantalla; con teclado, las teclas
function chipsGuia(accion) {
	const datos = ACCIONES_TUTORIAL[accion];
	if (!datos) return [];
	return esTactil ? datos.botones.map((id) => $(id).textContent.trim()) : datos.teclas;
}

function mostrarPasoGuia() {
	const p = pasoGuia();
	Object.assign(guia, { hecho: -1, desdeX: heroe.x, ultimoX: heroe.x, cuenta: 0, meta: null, enDialogo: false });
	// Saltar: el próximo mueble, si está cerca (si no, vale cualquier salto)
	if (p.accion === "saltar") {
		const o = guia.m.oficina.obstaculos.find((x) => x.x - x.medioAncho > heroe.x);
		guia.meta = o && o.x - heroe.x < TUTORIAL.saltoLejos ? o : null;
	}
	uiGuia.paso.textContent = `Paso ${guia.paso + 1} de ${pasosTutorial(guia.m).length}`;
	uiGuia.titulo.textContent = p.titulo || "";
	uiGuia.texto.textContent = (esTactil ? p.tactil : p.teclado) || p.teclado || p.tactil || "";
	uiGuia.teclas.innerHTML = "";
	for (const t of chipsGuia(p.accion)) {
		const k = document.createElement("kbd");
		k.textContent = t;
		uiGuia.teclas.appendChild(k);
	}
	uiGuia.caja.classList.remove("hecho");
	marcarBotonesGuia(p.accion);
	if (oficinaActual === guia.m) actualizarHudOficina();
}

// ¿Ya hizo lo que pide el paso? (se llama en cada cuadro)
function pasoCumplido(accion, dt) {
	switch (accion) {
		case "caminar":
			return Math.abs(heroe.x - guia.desdeX) >= TUTORIAL.caminar;
		case "saltar":
			return guia.meta ? heroe.x > guia.meta.x + guia.meta.medioAncho : heroe.velY > 0;
		case "agachar":
			if (heroe.agachado) guia.cuenta += dt;
			return guia.cuenta >= TUTORIAL.agachar;
		case "correr":
			if (heroe.corriendo) guia.cuenta += Math.abs(heroe.x - guia.ultimoX);
			return guia.cuenta >= TUTORIAL.correr;
		case "hablar":
			// Abrió una plática (o cualquier diálogo) y ya la cerró
			if (estado === "dialogo") guia.enDialogo = true;
			return guia.enDialogo && estado === "oficina";
		case "cafe":
			return cafeina > 0;
		default:
			return true; // una acción que no se conoce no traba el tutorial
	}
}

// Lo llama actualizar() en cada cuadro
function actualizarTutorial(dt) {
	if (!guia.m) return;
	if (oficinaActual !== guia.m) return ocultarGuia(); // ya salió (al mapa)
	// Se ve en la oficina y con una plática abierta (dice cómo pasar de frase)
	const ver = !guia.fin && (estado === "oficina" || estado === "dialogo");
	if (uiGuia.caja.hidden === ver) verCajaGuia(ver);
	if (!ver) return;
	const p = pasoGuia();
	if (guia.hecho >= 0) {
		guia.hecho += dt;
		if (guia.hecho >= TUTORIAL.pausa) siguientePasoGuia();
	} else if (pasoCumplido(p.accion, dt)) {
		guia.hecho = 0;
		uiGuia.caja.classList.add("hecho");
		marcarBotonesGuia(null);
		if (p.accion !== "cafe") sonar("acierto"); // el café ya tiene su propio sonido
	}
	guia.ultimoX = heroe.x;
}

function siguientePasoGuia() {
	guia.paso++;
	if (pasoGuia()) mostrarPasoGuia();
	else mostrarFinGuia();
}

// La tarjeta final: los botones que siempre están a la vista, e ir al mapa
function mostrarFinGuia() {
	const fin = guia.m.tutorial.fin || {};
	guia.fin = true;
	verCajaGuia(false);
	uiGuia.finTitulo.textContent = fin.titulo || "¡Listo!";
	uiGuia.finTexto.textContent = fin.texto || "";
	uiGuia.finLista.innerHTML = "";
	for (const b of fin.botones || []) {
		const li = document.createElement("li");
		const nombre = document.createElement("strong");
		nombre.textContent = b.boton;
		li.append(nombre, ` ${b.texto}`);
		uiGuia.finLista.appendChild(li);
	}
	uiGuia.finLista.hidden = !uiGuia.finLista.children.length;
	// Mientras se lee, el héroe no se mueve (controles.js no deja pasar las teclas)
	entrada.izq = entrada.der = entrada.correr = entrada.abajo = false;
	heroe.moviendo = heroe.corriendo = false;
	document.body.classList.add("con-dialogo"); // sin los botones de la pantalla encima
	uiGuia.fin.hidden = false;
	uiGuia.irMapa.focus();
	actualizarHudOficina();
}

// "Ir al mapa": sale por la puerta (con el Mundo 1 abriéndose, si se abrió)
function irAlMapaTrasTutorial() {
	ocultarGuia();
	if (estado === "oficina" && oficinaActual) salirDeOficina();
}

// "Quedarme aquí" (o Esc): sigue en la Cafetería, con el café puesto
function seguirTrasTutorial() {
	ocultarGuia();
	avisos.push({ texto: "Cuando quieras, vuelve a la puerta para salir", t: 0 });
	actualizarHudOficina();
}

// La barista no sirve antes de terminar los pasos: frente a la barra se
// avisa qué falta (cada TUTORIAL.avisoBarra segundos, no en cada cuadro)
function tutorialFrenaCafe(m) {
	const p = guiaActiva() && guia.m === m ? pasoGuia() : null;
	if (!p || p.accion === "cafe") return false;
	if (tiempo - guia.avisoBarra >= TUTORIAL.avisoBarra) {
		guia.avisoBarra = tiempo;
		avisos.push({ texto: `Primero termina la guía: ${p.titulo}`, t: 0 });
		sonar("candado");
	}
	return true;
}

// Lo que dice la barra de arriba mientras dura la guía
const textoHudTutorial = (m) => `${m.nombre} · ${etiquetaTutorial(m)}: aprende los botones`;
