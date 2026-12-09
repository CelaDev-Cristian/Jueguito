/* Camino a Celaque — qué preguntas se fallan más (para Talento). Ver juego/LEEME.md. */
"use strict";

// ---------- Estadísticas ----------
// Cada vez que sale una pregunta (Cueva, computadoras y repaso final) se
// anota, y también cada respuesta equivocada. Solo se guarda en ESTE
// navegador: sirve en una compu donde varias personas hacen la inducción.
// La ventana se abre desde el mapa con el nombre de pruebas (Kojima), y lo
// que se juega con ese nombre no se anota.
const CLAVE_ESTADISTICAS = "camino-a-celaque:estadisticas";

function leerEstadisticas() {
	try {
		const d = JSON.parse(localStorage.getItem(CLAVE_ESTADISTICAS) || "null");
		if (d && typeof d.preguntas === "object" && d.preguntas) return { preguntas: d.preguntas, terminados: Number(d.terminados) || 0 };
	} catch (e) {
		/* sin almacenamiento */
	}
	return { preguntas: {}, terminados: 0 };
}

function guardarEstadisticas(d) {
	try {
		localStorage.setItem(CLAVE_ESTADISTICAS, JSON.stringify(d));
	} catch (e) {
		/* sin almacenamiento */
	}
}

// fallo = false: la pregunta salió en pantalla; true: la respondieron mal
function anotarPregunta(modulo, pregunta, fallo) {
	anotarResumenSesion(modulo, pregunta, fallo);
	if (modoPruebas()) return;
	const d = leerEstadisticas();
	const clave = `${modulo}|${pregunta}`;
	const q = d.preguntas[clave] || (d.preguntas[clave] = { modulo, pregunta, vistas: 0, fallos: 0 });
	if (fallo) q.fallos++;
	else q.vistas++;
	guardarEstadisticas(d);
}

// ---------- Resumen de la sesión ----------
// A diferencia de leerEstadisticas() (el historial de todo lo jugado en
// este navegador), esto es solo de la partida actual: lo que se muestra en
// el resumen final de cada módulo (ver juego/interfaz/repaso.js). Se guarda
// en este navegador (igual que la constancia, solo vale la de quien está
// jugando) para poder volver a verlo aunque se recargue la página.
const CLAVE_RESUMEN_SESION = "camino-a-celaque:resumen-sesion";
const resumenSesion = {}; // { [modulo]: { claves: Set, falladas: Set, fallos: 0 } }

function guardarResumenSesion() {
	try {
		const modulosGuardados = {};
		for (const modulo in resumenSesion) {
			const r = resumenSesion[modulo];
			modulosGuardados[modulo] = { claves: [...r.claves], falladas: [...r.falladas], fallos: r.fallos };
		}
		localStorage.setItem(CLAVE_RESUMEN_SESION, JSON.stringify({ nombre: nombreJugador, modulos: modulosGuardados }));
	} catch (e) {
		/* sin almacenamiento */
	}
}

// Solo si todavía no hay nada en memoria (ej. se recargó la página): si ya se
// estaba jugando en esta misma carga, lo de memoria manda, no lo guardado.
function cargarResumenSesionSiVacio() {
	if (Object.keys(resumenSesion).length) return;
	try {
		const d = JSON.parse(localStorage.getItem(CLAVE_RESUMEN_SESION) || "null");
		if (!d || typeof d !== "object" || d.nombre !== nombreJugador || !d.modulos) return;
		for (const modulo in d.modulos) {
			const m = d.modulos[modulo];
			resumenSesion[modulo] = { claves: new Set(m.claves || []), falladas: new Set(m.falladas || []), fallos: Number(m.fallos) || 0 };
		}
	} catch (e) {
		/* sin almacenamiento */
	}
}

// Al volver a jugar (reiniciarProgreso en mapa.js): sin esto, una pregunta
// fallada en una partida anterior se quedaría marcada como fallada para
// siempre en el resumen final, aunque esta vez se conteste bien.
function borrarResumenSesion() {
	for (const modulo in resumenSesion) delete resumenSesion[modulo];
	try {
		localStorage.removeItem(CLAVE_RESUMEN_SESION);
	} catch (e) {
		/* sin almacenamiento */
	}
}

function anotarResumenSesion(modulo, pregunta, fallo) {
	const r = resumenSesion[modulo] || (resumenSesion[modulo] = { claves: new Set(), falladas: new Set(), fallos: 0 });
	if (fallo) {
		r.falladas.add(pregunta);
		r.fallos++;
	} else {
		r.claves.add(pregunta);
	}
	guardarResumenSesion();
}

// vistas: preguntas distintas que salieron; aPrimera: de esas, cuántas
// nunca se contestaron mal; fallos: intentos equivocados en total.
function resumenModulo(modulo) {
	const r = resumenSesion[modulo];
	if (!r) return { vistas: 0, aPrimera: 0, fallos: 0, falladas: [] };
	const vistas = r.claves.size;
	let aPrimera = 0;
	r.claves.forEach((p) => {
		if (!r.falladas.has(p)) aPrimera++;
	});
	return { vistas, aPrimera, fallos: r.fallos, falladas: [...r.falladas] };
}

function anotarInduccionTerminada() {
	if (modoPruebas()) return;
	const d = leerEstadisticas();
	d.terminados++;
	guardarEstadisticas(d);
}

const uiEstadisticas = {
	ventana: $("estadisticas"),
	resumen: $("estadisticas-resumen"),
	tabla: $("estadisticas-tabla"),
	borrar: $("estadisticas-borrar"),
	cerrar: $("estadisticas-cerrar"),
	boton: $("btn-estadisticas"),
};

// Las que más se fallan, primero
function abrirEstadisticas() {
	const d = leerEstadisticas();
	const filas = Object.values(d.preguntas).sort((a, b) => b.fallos - a.fallos || b.vistas - a.vistas);
	const vistas = filas.reduce((s, q) => s + q.vistas, 0);
	uiEstadisticas.resumen.textContent = filas.length
		? `Inducciones terminadas: ${d.terminados} · Veces que salió una pregunta: ${vistas} · Solo cuenta lo jugado en este navegador.`
		: "Todavía no hay datos: aquí aparecen las preguntas que se contestan en este navegador.";
	uiEstadisticas.tabla.innerHTML = "";
	for (const q of filas) {
		const tr = document.createElement("tr");
		for (const valor of [q.modulo, q.pregunta, q.vistas, q.fallos]) {
			const td = document.createElement("td");
			td.textContent = valor;
			tr.appendChild(td);
		}
		if (q.fallos > q.vistas) tr.classList.add("cuesta"); // más errores que veces que salió
		uiEstadisticas.tabla.appendChild(tr);
	}
	uiEstadisticas.tabla.closest("table").hidden = !filas.length;
	restaurarBotonBorrarEstadisticas();
	uiEstadisticas.ventana.hidden = false;
	uiEstadisticas.cerrar.focus();
}

function cerrarEstadisticas() {
	uiEstadisticas.ventana.hidden = true;
}

function restaurarBotonBorrarEstadisticas() {
	uiEstadisticas.borrar.classList.remove("confirmar");
	uiEstadisticas.borrar.textContent = "Borrar datos";
}

// Como "Empezar de cero": el primer toque pide confirmar
let confirmarBorrarEstadisticas = 0;
function borrarEstadisticas() {
	if (!uiEstadisticas.borrar.classList.contains("confirmar")) {
		uiEstadisticas.borrar.classList.add("confirmar");
		uiEstadisticas.borrar.textContent = "¿Seguro? Toca otra vez";
		clearTimeout(confirmarBorrarEstadisticas);
		confirmarBorrarEstadisticas = setTimeout(restaurarBotonBorrarEstadisticas, 3500);
		return;
	}
	guardarEstadisticas({ preguntas: {}, terminados: 0 });
	abrirEstadisticas();
}
