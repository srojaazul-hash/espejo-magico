// Espejo mágico (versión web): cámara, modelos de MediaPipe, bucle principal e información en pantalla.
// Traducción de espejo_magico.py. API de MediaPipe comprobada en el paquete publicado
// @mediapipe/tasks-vision 1.3.0 (vision.d.ts, 07/12/2026).
import { FilesetResolver, HandLandmarker, ImageSegmenter } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/vision_bundle.mjs";
import * as L from "./logica.js";
import { Ecos, Invisibilidad, Luces, dibujarConservar, lienzo, pintarMascara } from "./efectos.js";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm";
const MODELO_MANOS = "modelos/hand_landmarker.task";
const MODELO_SILUETA = "modelos/selfie_segmenter.tflite";
const ANCHO = 640;

const $ = (id) => document.getElementById(id);
const AYUDAS = {
  [L.INVISIBILIDAD]: "Muévete un poco para que aprenda lo que hay detrás de ti",
  [L.ECOS]: "Muévete, gira o baila",
  [L.PODER]: "Junta las manos para cargar la bola y sepáralas de golpe para lanzarla",
};

let video, alto, aspecto, frame, fctx, salida, sal, silL;
let manosTask, segmentador, invis, ecos, luces;
const sil = { datos: null, ancho: 0, alto: 0, cobertura: 0 };
const particulas = new L.Particulas();
const bolas = [new L.BolaEnergia(), new L.BolaEnergia()];   // una por persona
const menu = new L.Menu();
const encuesta = new L.Encuesta();
const op = L.crearOpciones();
let estadoEncuesta = null, preguntaPintada = -1, manosFalsas = null;
let modo = L.INVISIBILIDAD, manos = [], estadoMenu = null, cuatroManos = false;
let cuentaAtras = null, contador = 0, ultimoTiempoVideo = -1, ultimoTs = 0, tAnterior = null, fps = 0, verDatos = false;
const tiempos = { silueta: 0, manos: 0, efecto: 0 };

// ---------- Contador de visitantes (evidencia para el stand) ----------
// Una persona nueva = alguien delante 2 s seguidos después de al menos 4 s sin nadie.
let visitantes = Number(localStorage.getItem("espejo_visitantes") || 0);
let tPresente = null, tAusente = null, contado = false;
if (new URLSearchParams(location.search).has("reiniciar_contador")) { visitantes = 0; localStorage.setItem("espejo_visitantes", "0"); }

function contarVisitantes(t, presente) {
  if (presente) {
    tAusente = null;
    if (tPresente === null) tPresente = t;
    if (!contado && t - tPresente > 2) {
      contado = true;
      visitantes++;
      localStorage.setItem("espejo_visitantes", String(visitantes));
    }
  } else {
    if (tAusente === null) tAusente = t;
    if (t - tAusente > 4) { contado = false; tPresente = null; }
  }
}

// ---------- Respuestas de las preguntas finales (evidencia) ----------
// Se guardan en este navegador (sin nombres ni imágenes) y, si la página la sirve servir_web.py,
// también en el documento respuestas/respuestas_espejo.csv del portátil. Las que no se han podido
// enviar (servidor parado, CSV abierto en Excel) se reintentan con la siguiente respuesta y al
// arrancar. Tecla r: descargar todas las de este navegador en CSV.
const CLAVE_RESPUESTAS = "espejo_respuestas";
if (new URLSearchParams(location.search).has("borrar_respuestas")) localStorage.removeItem(CLAVE_RESPUESTAS);
let respuestasGuardadas = JSON.parse(localStorage.getItem(CLAVE_RESPUESTAS) || "[]");
let enDocumento = null;   // null: aún no se sabe; true/false: si el último envío llegó al documento
let enviando = false;
let sinServidor = false;  // página publicada sin servir_web.py (GitHub Pages): solo se guarda en el navegador

const dosCifras = (n) => String(n).padStart(2, "0");
function fechaLocal(d = new Date()) {
  return `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())} ` +
    `${dosCifras(d.getHours())}:${dosCifras(d.getMinutes())}:${dosCifras(d.getSeconds())}`;
}

function guardarRespuestas(respuestas) {
  respuestasGuardadas.push({ fecha: fechaLocal(), ...respuestas, enviada: false });
  localStorage.setItem(CLAVE_RESPUESTAS, JSON.stringify(respuestasGuardadas));
  enviarPendientes();
}

async function enviarPendientes() {
  if (enviando || sinServidor) return;
  enviando = true;
  try {
    for (const r of respuestasGuardadas.filter((x) => !x.enviada)) {
      const { enviada, ...datos } = r;
      let ok = false;
      try {
        const resp = await fetch("respuestas", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(datos),
        });
        ok = resp.ok;
        // 404/405/501: no hay nadie que reciba las respuestas (GitHub Pages). No se reintenta.
        if ([404, 405, 501].includes(resp.status)) { sinServidor = true; enDocumento = null; break; }
        if (!ok) console.warn("No se pudo guardar la respuesta en el documento:", resp.status, await resp.text());
      } catch (e) {
        console.warn("No se pudo guardar la respuesta en el documento (¿página publicada sin servir_web.py?)", e);
      }
      enDocumento = ok;
      if (!ok) break;   // se reintenta más tarde
      r.enviada = true;
      localStorage.setItem(CLAVE_RESPUESTAS, JSON.stringify(respuestasGuardadas));
    }
  } finally {
    enviando = false;
  }
}

function descargarRespuestas() {
  const blob = new Blob(["﻿" + L.respuestasCSV(respuestasGuardadas)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `respuestas_espejo_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function empezarPreguntas(t) {
  encuesta.empezar(t);
  estadoMenu = null;
  preguntaPintada = -1;
}

// ---------- Arranque ----------

function avisar(texto, error = false) {
  $("estado-inicio").textContent = texto;
  $("estado-inicio").classList.toggle("error", error);
}

async function crearSegmentador(vision, delegate) {
  return ImageSegmenter.createFromOptions(vision, {
    baseOptions: { modelAssetPath: MODELO_SILUETA, delegate },
    runningMode: "VIDEO",
    outputConfidenceMasks: true,
    outputCategoryMask: false,
  });
}

async function crearManos(vision, delegate) {
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: MODELO_MANOS, delegate },
    runningMode: "VIDEO",
    numHands: 2,
    // Más permisivo que el valor de MediaPipe (0,5): reconoce manos más lejanas (como en Python).
    minHandDetectionConfidence: 0.35,
    minHandPresenceConfidence: 0.4,
  });
}

/** Imagen de prueba animada en lugar de la webcam (?sin_camara): sirve para comprobar que la
 *  página, la librería y los modelos cargan y que el bucle funciona en un equipo sin cámara. */
function camaraDePrueba() {
  const c = lienzo(640, 480), x = c.getContext("2d");
  setInterval(() => {
    const t = performance.now() / 1000;
    x.fillStyle = "#3a5068"; x.fillRect(0, 0, 640, 480);
    x.fillStyle = "#c8a070"; x.fillRect(0, 380, 640, 100);
    x.fillStyle = "#d9c3a5";
    x.beginPath(); x.arc(320 + 80 * Math.sin(t), 170, 55, 0, 2 * Math.PI); x.fill();
    x.fillRect(250 + 80 * Math.sin(t), 225, 140, 255);
  }, 33);
  return c.captureStream(30);
}

async function iniciar() {
  $("empezar").disabled = true;
  try {
    const sinCamara = new URLSearchParams(location.search).has("sin_camara");
    if (!sinCamara && !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Este navegador no deja usar la cámara aquí. Abre la página con https:// (o en localhost) en Chrome, Edge o Firefox.");
    }
    avisar("Pidiendo permiso para usar la cámara…");
    video = $("camara");
    video.srcObject = sinCamara ? camaraDePrueba() : await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false,
    });
    await video.play();
    alto = Math.round(ANCHO * video.videoHeight / video.videoWidth);
    aspecto = ANCHO / alto;
    frame = lienzo(ANCHO, alto);
    fctx = frame.getContext("2d", { willReadFrequently: false });
    salida = $("salida");
    salida.width = ANCHO; salida.height = alto;
    sal = salida.getContext("2d");
    silL = lienzo(1, 1);
    invis = new Invisibilidad(ANCHO, alto);
    ecos = new Ecos(ANCHO, alto);
    luces = new Luces(ANCHO, alto);

    avisar("Cargando los modelos de inteligencia artificial (la primera vez tarda unos segundos)…");
    const vision = await FilesetResolver.forVisionTasks(WASM);
    try {
      manosTask = await crearManos(vision, "GPU");
    } catch (e) {
      console.warn("Manos con la tarjeta gráfica no disponible; se usa el procesador.", e);
      manosTask = await crearManos(vision, "CPU");
    }
    // Silueta con la tarjeta gráfica: medido en el HP, 12 ms frente a 24 con el procesador.
    try {
      segmentador = await crearSegmentador(vision, "GPU");
    } catch (e) {
      console.warn("Silueta con la tarjeta gráfica no disponible; se usa el procesador.", e);
      segmentador = await crearSegmentador(vision, "CPU");
    }
    $("inicio").hidden = true;
    $("hud").hidden = false;
    if (respuestasGuardadas.some((r) => !r.enviada)) enviarPendientes();
    if (sinCamara) {
      // Solo para pruebas: avanzar fotogramas a mano (el navegador no anima páginas ocultas) y
      // poner manos inventadas (lista de 21 puntos [x, y] por mano) en lugar de las detectadas.
      window.espejoPrueba = {
        async avanzar(n) {
          for (let i = 0; i < n; i++) { await new Promise((r) => setTimeout(r, 40)); bucle(performance.now(), false); }
        },
        cambiarModo(m) { modo = m; },
        ponerManos(lista) { manosFalsas = lista; },
        encuesta: () => ({ activa: encuesta.activa, indice: encuesta.indice, respuestas: { ...encuesta.respuestas },
          guardadas: respuestasGuardadas.length, cursor: estadoEncuesta && estadoEncuesta.cursor }),
        estado: () => ({ modo, fps, tiempos: { ...tiempos }, silueta: [sil.ancho, sil.alto], cobertura: sil.cobertura,
          fondoConocido: invis.conocido, manos: manos.length, particulas: particulas.length }),
      };
    }
    requestAnimationFrame(bucle);
  } catch (e) {
    console.error(e);
    const nombre = e && e.name;
    const texto = nombre === "NotAllowedError" ? "No se ha dado permiso para usar la cámara. Permítelo en el candado de la barra de direcciones y recarga."
      : nombre === "NotFoundError" ? "No se ha encontrado ninguna cámara."
      : "No se pudo arrancar: " + (e && e.message ? e.message : e);
    avisar(texto, true);
    $("empezar").disabled = false;
  }
}

// ---------- Bucle principal ----------

function bucle(ahora, seguir = true) {
  if (seguir) requestAnimationFrame(bucle);
  if (video.currentTime === ultimoTiempoVideo) return;   // la cámara aún no ha dado otra imagen
  ultimoTiempoVideo = video.currentTime;
  const t = ahora / 1000;
  const ts = Math.max(ahora, ultimoTs + 1);   // MediaPipe necesita tiempos crecientes
  ultimoTs = ts;
  contador++;
  let nuevoModo = modo;   // los cambios de modo se aplican al final del fotograma

  // Imagen volteada, como un espejo. MediaPipe trabaja sobre esta misma imagen.
  fctx.setTransform(-1, 0, 0, 1, ANCHO, 0);
  fctx.drawImage(video, 0, 0, ANCHO, alto);
  fctx.setTransform(1, 0, 0, 1, 0, 0);

  // 1. Silueta y manos: solo lo que necesita el modo.
  const a = performance.now();
  if (!encuesta.activa && (modo === L.INVISIBILIDAD || modo === L.ECOS)) {
    segmentador.segmentForVideo(frame, ts, (res) => {
      const mascaras = res.confidenceMasks;
      if (!mascaras || !mascaras.length) return;
      const m = mascaras.length >= 2 ? mascaras[1] : mascaras[0];   // la persona
      // Solo vale dentro de esta función: se copia reducida a un cuarto (como en Python, las
      // máscaras pequeñas bastan: el navegador las agranda con bordes suaves).
      const red = L.reducirMascara(m.getAsFloat32Array(), m.width, m.height, 4, sil.datos);
      sil.datos = red.datos; sil.ancho = red.ancho; sil.alto = red.alto;
    });
  }
  const b = performance.now();
  const manosCadaFotograma = modo === L.PODER || menu.abierto || encuesta.activa || (modo === L.INVISIBILIDAD && op.manos);
  const manosNuevas = manosCadaFotograma || contador % 2 === 0;
  if (manosNuevas) {
    const r = manosTask.detectForVideo(frame, ts);
    manos = (manosFalsas || r.landmarks || []).map((lm) => L.crearMano(lm, aspecto));
  }
  const c = performance.now();

  // 2. Menú con gestos, o las preguntas finales si están abiertas (entonces el menú no escucha).
  menu.maxDedos = L.dedosMaximos(modo);
  if (encuesta.activa) {
    estadoEncuesta = encuesta.actualizar(manos, t, aspecto);
    if (estadoEncuesta.evento === "fin") guardarRespuestas(encuesta.respuestas);
  } else if (manosNuevas) {
    estadoMenu = menu.actualizar(manos, t, aspecto);
    if (estadoMenu.evento === "siguiente_modo") nuevoModo = L.siguiente(modo);
    else if (estadoMenu.evento === "opcion" && L.aplicarOpcion(modo, estadoMenu.opcion, op) === L.CAPTURAR_FONDO) cuentaAtras = t + 3;
    else if (estadoMenu.evento === "preguntas") empezarPreguntas(t);
  }
  if (op.dosPersonas !== cuatroManos) {   // dos personas: hasta 4 manos (más lento, por eso es opcional)
    cuatroManos = op.dosPersonas;
    manosTask.setOptions({ numHands: cuatroManos ? 4 : 2 });
  }
  particulas.cambiarEstilo(op.poder);

  // 3. Efecto del modo.
  if (sil.datos && contador % 10 === 0) {
    let s = 0;
    for (let i = 0; i < sil.datos.length; i += 7) s += sil.datos[i];
    sil.cobertura = (s * 7) / sil.datos.length;
  }
  if (encuesta.activa) {   // preguntas: el espejo normal, oscurecido para que se lea el texto
    sal.drawImage(frame, 0, 0);
    sal.fillStyle = "rgba(0,0,0,0.5)";
    sal.fillRect(0, 0, ANCHO, alto);
  } else if ((modo === L.INVISIBILIDAD || modo === L.ECOS) && !sil.datos) {
    sal.drawImage(frame, 0, 0);
  } else if (modo === L.INVISIBILIDAD) {
    if (cuentaAtras !== null && t >= cuentaAtras) { invis.capturar(frame); cuentaAtras = null; }
    else if (cuentaAtras === null && contador % 2 === 0) invis.aprender(frame, sil);
    const visibles = op.manos ? manos : [];
    const cabezas = op.cabeza ? L.cabezasPorSilueta(sil.datos, sil.ancho, sil.alto, { paso: 1 }) : [];
    const conservar = visibles.length || cabezas.length ? (ctx, w, h) => dibujarConservar(ctx, w, h, visibles, cabezas) : null;
    invis.componer(sal, frame, sil, t, {
      ondulacion: op.sombra ? 3 : 0, brilloBorde: op.sombra ? 0.35 : 0, ensanchar: op.sombra ? 0 : 12, conservar,
    });
  } else if (modo === L.ECOS) {
    if (contador % 3 === 0) invis.aprender(frame, sil);   // sigue aprendiendo el fondo para la invisibilidad
    pintarMascara(silL, sil.datos, sil.ancho, sil.alto);
    ecos.anadir(t, frame, silL);
    ecos.componer(sal, frame, silL, t, { copias: op.copias, colores: op.colores });
  } else {
    const dt = tAnterior === null ? 0 : Math.min(0.1, t - tAnterior);
    const parejas = L.emparejarManos(manos, aspecto);
    bolas.forEach((bola, i) => bola.actualizar(parejas[i] || [], t, aspecto));
    if (!menu.abierto) {
      const activas = parejas.slice(0, bolas.length).filter((_, i) => bolas[i].estado !== L.LANZADA).flat();
      particulas.emitirDesdeManos(activas, ANCHO, alto, t);
    }
    particulas.actualizar(dt);
    luces.limpiar();
    luces.particulas(particulas);
    parejas.slice(0, bolas.length).forEach((pareja, i) => {
      if (op.poder === L.RAYOS && bolas[i].estado !== L.LANZADA) luces.rayos(pareja);
    });
    bolas.forEach((bola, i) => {
      if (bola.estado === L.CARGANDO && parejas[i]) luces.bola(bola, parejas[i], op.poder, t);
      else if (bola.estado === L.LANZADA) luces.explosion(bola, t, op.poder);
    });
    luces.componer(sal, frame);
  }
  const d = performance.now();

  // 4. Información en pantalla.
  if (tAnterior !== null && t > tAnterior) fps = fps ? 0.9 * fps + 0.1 / (t - tAnterior) : 1 / (t - tAnterior);
  tAnterior = t;
  tiempos.silueta = b - a; tiempos.manos = c - b; tiempos.efecto = d - c;
  contarVisitantes(t, manos.length > 0 || (modo !== L.PODER && sil.cobertura > 0.03));
  if (!encuesta.activa) dibujarAnillo();
  actualizarHud(t);
  actualizarPreguntas();

  modo = nuevoModo;
}

function dibujarAnillo() {
  if (!estadoMenu || !estadoMenu.punto || estadoMenu.progreso <= 0) return;
  const x = estadoMenu.punto[0] * ANCHO, y = estadoMenu.punto[1] * alto;
  sal.save();
  sal.lineWidth = 3;
  sal.strokeStyle = "rgba(80,80,80,0.9)";
  sal.beginPath(); sal.arc(x, y, 24, 0, 2 * Math.PI); sal.stroke();
  sal.lineWidth = 5;
  sal.strokeStyle = "#ffd000";
  sal.beginPath(); sal.arc(x, y, 24, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * estadoMenu.progreso); sal.stroke();
  if (estadoMenu.gesto === "dedos") {
    sal.fillStyle = "#ffd000";
    sal.font = "bold 20px system-ui, sans-serif";
    sal.textAlign = "center"; sal.textBaseline = "middle";
    sal.fillText(String(estadoMenu.dedos), x, y);
  }
  sal.restore();
}

function textoEstado() {
  if (modo === L.INVISIBILIDAD) {
    const activas = [["sombra", op.sombra], ["manos", op.manos], ["cabeza", op.cabeza]].filter(([, v]) => v).map(([n]) => n);
    return activas.length ? "Visible: " + activas.join(", ") : "Invisible del todo";
  }
  if (modo === L.ECOS) return `${op.copias} copias, ${op.colores ? "de colores" : "sin colores"}`;
  return "Poder: " + L.ESTILOS[op.poder].nombre + (op.dosPersonas ? " · dos personas" : "");
}

function actualizarHud(t) {
  $("modo").textContent = L.NOMBRES[modo];
  $("opciones").textContent = textoEstado();
  $("ayuda").textContent = AYUDAS[modo];
  const pendientes = respuestasGuardadas.filter((r) => !r.enviada).length;
  const documento = enDocumento === null || sinServidor ? "" : pendientes ? ` (${pendientes} sin pasar al documento)` : " (en el documento)";
  $("visitantes").textContent = `Personas que lo han probado en este equipo: ${visitantes} · respuestas: ${respuestasGuardadas.length}${documento}`;
  const menuEl = $("menu");
  menuEl.hidden = !menu.abierto;
  if (menu.abierto) {
    $("menu-titulo").textContent = "Menú · " + L.NOMBRES[modo];
    $("menu-lineas").innerHTML = L.textosMenu(modo, op).map((l) => `<li>${l}</li>`).join("");
  }
  const aviso = modo === L.INVISIBILIDAD && cuentaAtras !== null ? "Sal del encuadre: " + Math.ceil(cuentaAtras - t) : "";
  $("aviso").textContent = aviso;
  $("aviso").hidden = !aviso;
  $("fondo").textContent = modo === L.INVISIBILIDAD && invis.conocido < 0.98 ? `Fondo conocido: ${Math.round(100 * invis.conocido)} %` : "";
  $("datos").hidden = !verDatos;
  if (verDatos) {
    $("datos").textContent = `${fps.toFixed(0)} fps · silueta ${tiempos.silueta.toFixed(0)} ms · manos ${tiempos.manos.toFixed(0)} ms · efecto ${tiempos.efecto.toFixed(0)} ms`;
  }
}

/** Pantalla de las preguntas (HTML encima del espejo, en coordenadas de 0 a 1 de la ventana,
 *  las mismas que el cursor). Los botones solo se rehacen al cambiar de pregunta. */
function actualizarPreguntas() {
  $("hud").hidden = encuesta.activa;
  $("preguntas").hidden = !encuesta.activa;
  if (!encuesta.activa) return;
  const pct = (v) => `${(100 * v).toFixed(2)}%`;
  if (preguntaPintada !== encuesta.indice) {
    preguntaPintada = encuesta.indice;
    const p = encuesta.pregunta;
    $("pregunta-num").textContent = `Pregunta ${Math.min(encuesta.indice + 1, encuesta.preguntas.length)} de ${encuesta.preguntas.length}`;
    $("pregunta-texto").textContent = p.texto;
    const cont = $("respuestas");
    cont.innerHTML = "";
    encuesta.cajas().forEach((c, i) => {
      const b = document.createElement("div");
      b.className = "respuesta";
      Object.assign(b.style, { left: pct(c.x), top: pct(c.y), width: pct(c.ancho), height: pct(c.alto) });
      const relleno = document.createElement("div");
      relleno.className = "relleno";
      const texto = document.createElement("span");
      texto.textContent = p.respuestas[i];
      b.append(relleno, texto);
      cont.append(b);
    });
  }
  const terminada = encuesta.terminada;
  $("pregunta-cabecera").hidden = terminada;
  $("respuestas").hidden = terminada;
  $("gracias").hidden = !terminada;
  const e = estadoEncuesta || {};
  [...$("respuestas").children].forEach((b, i) => {
    const sobre = i === e.sobre;
    b.classList.toggle("sobre", sobre);
    b.firstChild.style.width = sobre ? pct(e.progreso || 0) : "0";
  });
  const cursor = $("cursor");
  cursor.hidden = terminada || !e.cursor;
  if (e.cursor) Object.assign(cursor.style, { left: pct(e.cursor[0]), top: pct(e.cursor[1]) });
}

// ---------- Teclas de respaldo y botones ----------

document.addEventListener("keydown", (e) => {
  if (!salida) return;
  if (e.key === "1" || e.key === "2" || e.key === "3") modo = L.MODOS[Number(e.key) - 1];
  else if (e.key === " ") { modo = L.siguiente(modo); e.preventDefault(); }
  else if (e.key === "d") verDatos = !verDatos;
  else if (e.key === "p") pantallaCompleta();
  else if (e.key === "e") { if (encuesta.activa) encuesta.activa = false; else empezarPreguntas(performance.now() / 1000); }
  else if (e.key === "r") descargarRespuestas();
});

function pantallaCompleta() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
}

$("empezar").addEventListener("click", iniciar);
window.espejoCargado = true;   // index.html lo mira para avisar si el programa no llegó a cargarse
$("completa").addEventListener("click", pantallaCompleta);
