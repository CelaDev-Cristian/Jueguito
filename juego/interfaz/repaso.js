/* Camino a Celaque — resumen final y constancia de la inducción. Ver juego/LEEME.md. */
"use strict";

// ---------- Resumen final ----------
// Al completar los 6 módulos, antes de la bienvenida: un resumen de cómo
// le fue en cada módulo (ya no un repaso con preguntas nuevas), tomado de
// resumenModulo() en estadisticas.js — lo que se contestó bien a la
// primera y los intentos fallidos de la partida que se está jugando.
const uiRepaso = {
	ventana: $("repaso"),
	resumen: $("repaso-resumen"),
	continuar: $("repaso-continuar"),
	reiniciar: $("repaso-reiniciar"),
};

function filaResumen(m) {
	const { vistas, aPrimera, fallos, falladas } = resumenModulo(m.nombre);
	const li = document.createElement("li");
	li.className = "repaso-fila" + (vistas && !fallos ? " perfecto" : "");
	const cabecera = document.createElement("div");
	cabecera.className = "repaso-fila-cabecera";
	const nombre = document.createElement("span");
	nombre.className = "repaso-fila-nombre";
	nombre.textContent = m.nombre;
	const datos = document.createElement("span");
	datos.className = "repaso-fila-datos";
	datos.textContent = vistas
		? `${aPrimera}/${vistas} a la primera · ${fallos} intento${fallos === 1 ? "" : "s"} fallido${fallos === 1 ? "" : "s"}`
		: "Sin preguntas";
	cabecera.append(nombre, datos);
	li.append(cabecera);
	if (falladas.length) {
		const lista = document.createElement("ul");
		lista.className = "repaso-fila-fallos";
		falladas.forEach((p) => {
			const item = document.createElement("li");
			item.textContent = p;
			lista.appendChild(item);
		});
		li.append(lista);
	}
	return li;
}

// revision: true cuando se reabre desde el mapa solo para consultarlo (botón
// "Ver mi resumen"), no al completar el juego — ahí, al cerrarlo, se vuelve
// derecho al mapa en vez de repetir la victoria y contar otra inducción más.
let repasoEsRevision = false;
function abrirRepaso(revision = false) {
	repasoEsRevision = revision;
	cargarResumenSesionSiVacio();
	estado = "repaso";
	ocultarMapaUI();
	uiRepaso.resumen.innerHTML = "";
	modulosPrincipales().forEach((m) => uiRepaso.resumen.appendChild(filaResumen(m)));
	uiRepaso.ventana.hidden = false;
	// "Jugar de nuevo" solo tiene sentido viendo el resumen ya terminado (desde
	// el mapa): en el flujo normal de terminar el juego, ya sale en la victoria.
	uiRepaso.reiniciar.hidden = !revision;
	uiRepaso.continuar.focus();
}

// Desde el resumen ya visto (botón "Ver mi resumen" del mapa): reinicia el
// progreso sin pasar por la pantalla de victoria (no es la primera vez).
function reiniciarDesdeRepaso() {
	uiRepaso.ventana.hidden = true;
	reiniciarProgreso(false);
	abrirMapa();
}

function cerrarRepaso() {
	uiRepaso.ventana.hidden = true;
	if (repasoEsRevision) {
		abrirMapa();
		return;
	}
	guardarConstancia();
	anotarInduccionTerminada();
	ganar();
}

// ---------- Constancia ----------
// Una hoja con el nombre, la fecha y los módulos. Se "descarga" con la
// ventana de imprimir del navegador (Guardar como PDF): funciona igual
// abriendo index.html con doble clic, sin servidor.
const CLAVE_CONSTANCIA = "camino-a-celaque:constancia";

function guardarConstancia() {
	try {
		localStorage.setItem(CLAVE_CONSTANCIA, JSON.stringify({ nombre: nombreJugador, fecha: new Date().toISOString() }));
	} catch (e) {
		/* sin almacenamiento */
	}
}

// Solo vale la de quien está jugando: otra persona pudo terminar antes en
// este navegador y "Empezar de cero" no siempre se usa
function leerConstancia() {
	try {
		const d = JSON.parse(localStorage.getItem(CLAVE_CONSTANCIA) || "null");
		return d && typeof d === "object" && d.nombre === nombreJugador ? d : null;
	} catch (e) {
		return null;
	}
}

function borrarConstancia() {
	try {
		localStorage.removeItem(CLAVE_CONSTANCIA);
	} catch (e) {
		/* sin almacenamiento */
	}
}

// Botón del mapa con todo completo: la constancia o, si este jugador
// todavía no vio el resumen final (recargó antes de que saliera), el resumen
function constanciaDesdeMapa() {
	if (leerConstancia()) imprimirConstancia();
	else abrirRepaso();
}

// Botón aparte del mapa: volver a consultar el resumen ya visto, sin repetir
// la pantalla de victoria ni contar la inducción otra vez.
function verResumenDesdeMapa() {
	abrirRepaso(true);
}

const fechaLarga = (f) => f.toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });

// Llena la hoja (oculta en pantalla; style.css → @media print la muestra)
function prepararConstancia() {
	const d = leerConstancia();
	const fecha = d && d.fecha ? new Date(d.fecha) : new Date();
	$("constancia-nombre").textContent = nombreJugador;
	$("constancia-fecha").textContent = `${CFG.textos.titulo} · ${fechaLarga(isNaN(fecha) ? new Date() : fecha)}`;
	const lista = $("constancia-modulos");
	lista.innerHTML = "";
	for (const m of modulos) {
		const li = document.createElement("li");
		// "Seguridad de la información" ya dice Seguridad: no se repite
		li.textContent = !m.sistema || m.sistema.includes(m.nombre) ? m.sistema || m.nombre : `${m.nombre} · ${m.sistema}`;
		lista.appendChild(li);
	}
}

function imprimirConstancia() {
	prepararConstancia();
	window.print();
}
// También con Ctrl+P la hoja sale llena
window.addEventListener("beforeprint", prepararConstancia);
