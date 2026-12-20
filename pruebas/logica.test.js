// Pruebas de la lógica del espejo web (las mismas que pruebas/test_espejo.py en Python).
// Ejecutar desde web_espejo:  node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BolaEnergia, CAPTURAR_FONDO, CARGANDO, ECOS, Encuesta, FUEGO, HIELO, INVISIBILIDAD, LANZADA, MAGIA, Menu, NADA, PODER,
  Particulas, RAYOS, aplicarOpcion, cabezasPorSilueta, cajasRespuestas, colorMagia, crearMano, crearOpciones,
  dedosExtendidos, dedosMaximos, emparejarManos, manoQueApunta, pinzaMenu, reducirMascara, respuestasCSV, siguiente,
  textosMenu, yemasPx,
} from "../js/logica.js";

const ASPECTO = 160 / 120;
const TODOS = ["pulgar", "indice", "corazon", "anular", "menique"];

/** Mano de frente con forma realista (como mano_dedos en las pruebas de Python). */
function manoDedos(extendidos = [], cx = 0.5, cy = 0.5, pinza = false) {
  const p = Array.from({ length: 21 }, () => [0, 0]);
  p[0] = [cx, cy + 0.10];
  const bases = { indice: [5, -0.03], corazon: [9, -0.01], anular: [13, 0.01], menique: [17, 0.03] };
  for (const [nombre, [mcp, dx]] of Object.entries(bases)) {
    const x = cx + dx;
    p[mcp] = [x, cy];
    if (extendidos.includes(nombre)) { p[mcp + 1] = [x, cy - 0.04]; p[mcp + 2] = [x, cy - 0.065]; p[mcp + 3] = [x, cy - 0.085]; }
    else { p[mcp + 1] = [x, cy - 0.03]; p[mcp + 2] = [x, cy - 0.01]; p[mcp + 3] = [x, cy + 0.03]; }
  }
  p[1] = [cx - 0.03, cy + 0.07]; p[2] = [cx - 0.05, cy + 0.05]; p[3] = [cx - 0.065, cy + 0.03];
  p[4] = extendidos.includes("pulgar") ? [cx - 0.09, cy] : [cx - 0.01, cy + 0.03];
  if (pinza) { p[8] = [cx - 0.05, cy - 0.02]; p[4] = [cx - 0.051, cy - 0.019]; }
  return crearMano(p, ASPECTO);
}

// ---------- Dedos y pinza ----------

test("cuenta los dedos extendidos", () => {
  const casos = [[0, []], [1, ["indice"]], [2, ["indice", "corazon"]], [3, ["indice", "corazon", "anular"]],
    [4, ["indice", "corazon", "anular", "menique"]], [5, TODOS]];
  for (const [esperado, ext] of casos) assert.equal(dedosExtendidos(manoDedos(ext), ASPECTO), esperado);
});

test("no depende del tamaño de la mano", () => {
  const grande = manoDedos(["indice", "corazon"]);
  const pequena = crearMano(grande.puntos.map(([x, y]) => [0.5 + (x - 0.5) / 2, 0.5 + (y - 0.5) / 2]), ASPECTO);
  assert.equal(dedosExtendidos(pequena, ASPECTO), 2);
});

test("un puño no es una pinza", () => {
  assert.equal(pinzaMenu(manoDedos([]), ASPECTO), null);
  assert.notEqual(pinzaMenu(manoDedos([], 0.5, 0.5, true), ASPECTO), null);
});

// ---------- Menú ----------

function mantener(menu, manos, t0, segundos, fps = 20) {
  const eventos = [];
  for (let i = 0; i <= Math.round(segundos * fps); i++) {
    const e = menu.actualizar(manos, t0 + i / fps, ASPECTO);
    if (e.evento) eventos.push([e.evento, e.opcion]);
  }
  return eventos;
}
const PINZA = [manoDedos([], 0.5, 0.5, true)], DOS = [manoDedos(["indice", "corazon"])], PUNO = [manoDedos([])];

test("abrir el menú y elegir", () => {
  const m = new Menu();
  assert.deepEqual(mantener(m, PINZA, 0, 1.2), [["abrir", 0]]);
  assert.deepEqual(mantener(m, DOS, 1.3, 0.8), [["opcion", 2]]);
  assert.equal(m.abierto, false);
});

test("con el menú cerrado los dedos no hacen nada", () => {
  assert.deepEqual(mantener(new Menu(), DOS, 0, 3), []);
});

test("pinza con el menú abierto cambia de modo", () => {
  const m = new Menu();
  mantener(m, PINZA, 0, 1.2);
  mantener(m, PUNO, 1.3, 0.3);
  assert.deepEqual(mantener(m, PINZA, 1.7, 0.8), [["siguiente_modo", 0]]);
  assert.equal(m.abierto, true);
});

test("hay que soltar entre acciones", () => {
  assert.deepEqual(mantener(new Menu(), PINZA, 0, 4), [["abrir", 0]]);
});

test("el menú se cierra solo", () => {
  const m = new Menu({ cerrarTras: 2 });
  mantener(m, PINZA, 0, 1.2);
  assert.deepEqual(mantener(m, [], 1.3, 3), [["cerrar", 0]]);
});

test("la mano abierta solo cuenta si el modo la usa", () => {
  for (const [maximo, esperado] of [[4, []], [5, [["opcion", 5]]]]) {
    const m = new Menu();
    m.maxDedos = maximo;
    mantener(m, PINZA, 0, 1.2);
    assert.deepEqual(mantener(m, [manoDedos(TODOS)], 1.3, 0.8), esperado);
  }
});

// ---------- Opciones ----------

test("opciones de cada modo", () => {
  const op = crearOpciones();
  aplicarOpcion(INVISIBILIDAD, 1, op); aplicarOpcion(INVISIBILIDAD, 2, op); aplicarOpcion(INVISIBILIDAD, 3, op);
  assert.deepEqual([op.sombra, op.manos, op.cabeza], [false, true, true]);
  assert.equal(aplicarOpcion(INVISIBILIDAD, 4, op), CAPTURAR_FONDO);
  aplicarOpcion(ECOS, 3, op); aplicarOpcion(ECOS, 4, op);
  assert.deepEqual([op.copias, op.colores], [8, false]);
  aplicarOpcion(PODER, 2, op);
  assert.equal(op.poder, RAYOS);
  aplicarOpcion(PODER, 5, op);
  assert.equal(op.dosPersonas, true);
});

test("una línea de menú por número de dedos y orden de los modos", () => {
  const op = crearOpciones();
  for (const modo of [INVISIBILIDAD, ECOS, PODER]) assert.equal(textosMenu(modo, op).length, dedosMaximos(modo));
  assert.equal(siguiente(INVISIBILIDAD), ECOS);
  assert.equal(siguiente(PODER), INVISIBILIDAD);
});

// ---------- Personas ----------

test("emparejar manos por persona", () => {
  const m = (x) => manoDedos(TODOS, x, 0.5);
  assert.deepEqual(emparejarManos([], ASPECTO), []);
  const cuatro = emparejarManos([m(0.8), m(0.15), m(0.65), m(0.3)], ASPECTO);
  assert.deepEqual(cuatro.map((g) => g.map((x) => Math.round(x.centro[0] * 100) / 100)), [[0.15, 0.3], [0.65, 0.8]]);
  assert.deepEqual(emparejarManos([m(0.1), m(0.6), m(0.7)], ASPECTO).map((g) => g.length), [1, 2]);
});

// ---------- Bola ----------

function mover(bola, t0, t1, separacion, fps = 20) {
  const eventos = [];
  for (let i = 0; i <= Math.round((t1 - t0) * fps); i++) {
    const t = t0 + i / fps, s = separacion(t);
    const e = bola.actualizar([manoDedos(TODOS, 0.5 - s / 2, 0.5), manoDedos(TODOS, 0.5 + s / 2, 0.5)], t, ASPECTO);
    if (e) eventos.push(e);
  }
  return eventos;
}

test("cargar y lanzar la bola", () => {
  const b = new BolaEnergia({ tiempoCarga: 1 });
  assert.deepEqual(mover(b, 0, 1, () => 0.1), ["carga"]);
  assert.equal(b.estado, CARGANDO);
  assert.ok(mover(b, 1.05, 1.2, (t) => 0.1 + (t - 1.05) * 3.3).includes("lanza"));
  assert.equal(b.estado, LANZADA);
  assert.ok(b.potencia > 0.9);
});

test("separar despacio cancela; lanzar sin cargar no vale", () => {
  const b = new BolaEnergia({ tiempoCarga: 1 });
  mover(b, 0, 0.5, () => 0.1);
  const e = mover(b, 0.55, 3, (t) => 0.1 + (t - 0.55) * 0.12);
  assert.ok(e.includes("cancela") && !e.includes("lanza"));
  assert.equal(b.estado, NADA);
  const c = new BolaEnergia({ tiempoCarga: 1 });
  mover(c, 0, 0.1, () => 0.1);
  assert.ok(!mover(c, 0.15, 0.3, (t) => 0.1 + (t - 0.15) * 3.3).includes("lanza"));
});

// ---------- Partículas ----------

test("el fuego sube y el hielo cae", () => {
  const fuego = new Particulas({ estilo: FUEGO });
  fuego.emitir([[80, 60]], 20);
  const y0 = fuego.lista.reduce((s, p) => s + p.y, 0) / fuego.length;
  fuego.actualizar(0.1);
  assert.ok(fuego.lista.reduce((s, p) => s + p.y, 0) / fuego.length < y0);
  fuego.actualizar(1);
  assert.equal(fuego.length, 0);
  const hielo = new Particulas({ estilo: HIELO });
  hielo.emitir([[80, 60]], 20);
  hielo.actualizar(0.5);
  assert.ok(hielo.lista.reduce((s, p) => s + p.y, 0) / hielo.length > 60);
  assert.ok(hielo.length > 0);
});

test("límite de partículas, cambio de poder y colores de la magia", () => {
  const p = new Particulas({ maximo: 50 });
  for (let i = 0; i < 20; i++) p.emitir([[10, 10], [20, 20]], 5);
  assert.equal(p.length, 50);
  p.cambiarEstilo(MAGIA);
  assert.equal(p.length, 0);
  const a = colorMagia(0), b = colorMagia(120);
  assert.ok(Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 100);
  assert.equal(yemasPx([manoDedos(TODOS), manoDedos(TODOS, 0.3)], 160, 120).length, 10);
});

// ---------- Cabezas por la silueta ----------

test("cabezas de dos personas a distinta distancia", () => {
  const W = 160, H = 120, m = new Float32Array(W * H);
  for (const [cx, r] of [[40, 8], [120, 12]]) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const cabeza = (y - 30) ** 2 + (x - cx) ** 2 <= r * r;
      const cuerpo = y >= 30 + r && x >= cx - 2 * r && x < cx + 2 * r;
      if (cabeza || cuerpo) m[y * W + x] = 1;
    }
  }
  for (const paso of [4, 1]) {   // la web usa paso 1 con la máscara ya reducida
    const cajas = cabezasPorSilueta(m, W, H, { paso }).sort((a, b) => a.x - b.x);
    assert.equal(cajas.length, 2);
    for (const [caja, [cx, r]] of cajas.map((c, i) => [c, [[40, 8], [120, 12]][i]])) {
      assert.ok(Math.abs((caja.x + caja.ancho / 2) * W - cx) <= 5, "centro de la cabeza");
      assert.ok(caja.y * H < 30 - r + 6, "empieza en lo alto de la cabeza");
      assert.ok(caja.ancho * W < 3 * r, "tan ancha como la cabeza, no el cuerpo");
    }
  }
});

// ---------- Máscaras ----------

test("reducir una máscara hace la media de cada bloque", () => {
  const W = 8, H = 4, m = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < 4; x++) m[y * W + x] = 1;   // mitad izquierda
  m[0 * W + 4] = 1;   // un píxel suelto en el bloque de arriba a la derecha
  const r = reducirMascara(m, W, H, 4);
  assert.equal(r.ancho, 2);
  assert.equal(r.alto, 1);
  assert.deepEqual(Array.from(r.datos), [1, 1 / 16]);
  const otra = reducirMascara(m, W, H, 4, r.datos);   // reutiliza el destino
  assert.equal(otra.datos, r.datos);
});

// ---------- Preguntas finales ----------

const ABIERTA_IZQ = manoDedos(TODOS, 0.3, 0.5), ABIERTA_DER = manoDedos(TODOS, 0.7, 0.5);

test("las dos manos abiertas con el menú abierto abren las preguntas", () => {
  const m = new Menu();
  mantener(m, PINZA, 0, 1.2);
  mantener(m, PUNO, 1.3, 0.3);
  assert.deepEqual(mantener(m, [ABIERTA_IZQ, ABIERTA_DER], 1.7, 1.2), [["preguntas", 0]]);
  assert.equal(m.abierto, false);
});

test("las dos manos abiertas con el menú cerrado no hacen nada", () => {
  assert.deepEqual(mantener(new Menu(), [ABIERTA_IZQ, ABIERTA_DER], 0, 3), []);
});

test("una mano abierta en poderes sigue siendo la opción 5", () => {
  const m = new Menu();
  m.maxDedos = dedosMaximos(PODER);
  mantener(m, PINZA, 0, 1.2);
  mantener(m, PUNO, 1.3, 0.3);
  assert.deepEqual(mantener(m, [ABIERTA_IZQ], 1.7, 0.8), [["opcion", 5]]);
});

test("cajas de respuestas grandes, dentro de la pantalla y sin solaparse", () => {
  for (const n of [2, 4]) {
    const cajas = cajasRespuestas(n);
    assert.equal(cajas.length, n);
    for (const c of cajas) {
      assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.ancho <= 1 && c.y + c.alto <= 1);
      assert.ok(c.ancho >= 0.3 && c.alto >= 0.25, "grandes");
    }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = cajas[i], b = cajas[j];
      const solapan = a.x < b.x + b.ancho && b.x < a.x + a.ancho && a.y < b.y + b.alto && b.y < a.y + a.alto;
      assert.ok(!solapan);
    }
  }
  assert.equal(new Set(cajasRespuestas(2).map((c) => c.y)).size, 1, "dos respuestas en una fila");
});

/** Mano con el índice estirado cuya punta cae en el punto (sx, sy) de la pantalla. */
function apuntando(enc, sx, sy) {
  const [x0, y0, x1, y1] = enc.zona;
  const ix = x0 + sx * (x1 - x0), iy = y0 + sy * (y1 - y0);
  return manoDedos(["indice"], ix + 0.03, iy + 0.085);
}
const centro = (c) => [c.x + c.ancho / 2, c.y + c.alto / 2];

function moverYMantener(enc, mano, t0, segundos, fps = 20) {
  const eventos = [];
  for (let i = 0; i <= Math.round(segundos * fps); i++) {
    const e = enc.actualizar(mano ? [mano] : [], t0 + i / fps, ASPECTO);
    if (e.evento) eventos.push(e.evento);
  }
  return eventos;
}

test("el índice apunta a la caja correcta", () => {
  const enc = new Encuesta();
  enc.empezar(0);
  const caja = enc.cajas()[3];
  moverYMantener(enc, apuntando(enc, ...centro(caja)), 0, 0.5);
  const e = enc.actualizar([apuntando(enc, ...centro(caja))], 0.6, ASPECTO);
  assert.equal(e.sobre, 3);
  assert.ok(Math.abs(e.cursor[0] - centro(caja)[0]) < 0.01 && Math.abs(e.cursor[1] - centro(caja)[1]) < 0.01);
});

test("responder las tres preguntas manteniendo el dedo", () => {
  const enc = new Encuesta();
  enc.empezar(0);
  const fuera = apuntando(enc, 0.5, 0.1);   // encima de las respuestas, donde está la pregunta
  let t = 0;
  const eventos = [];
  for (const elegida of [1, 0, 0]) {
    eventos.push(...moverYMantener(enc, fuera, t, 0.5)); t += 0.55;
    eventos.push(...moverYMantener(enc, apuntando(enc, ...centro(enc.cajas()[elegida])), t, 1.5)); t += 1.55;
  }
  assert.deepEqual(eventos, ["respuesta", "respuesta", "fin"]);
  assert.deepEqual(enc.respuestas, { curso: "2.º", modelo: "Claude (Anthropic)", proyecto: "Sí" });
  assert.deepEqual(moverYMantener(enc, null, t, 3.2), ["salir"]);
  assert.equal(enc.activa, false);
});

test("con el dedo quieto no se responde también la pregunta siguiente", () => {
  const enc = new Encuesta();
  enc.empezar(0);
  moverYMantener(enc, apuntando(enc, 0.5, 0.1), 0, 0.5);
  const mano = apuntando(enc, ...centro(enc.cajas()[0]));
  assert.deepEqual(moverYMantener(enc, mano, 0.55, 4), ["respuesta"]);
  assert.equal(enc.indice, 1);
});

test("si no hay nadie delante, las preguntas se abandonan", () => {
  const enc = new Encuesta();
  enc.empezar(0);
  assert.deepEqual(moverYMantener(enc, null, 0, 21, 2), ["abandonar"]);
  assert.equal(enc.activa, false);
});

test("apunta la mano con el índice estirado, no el puño", () => {
  const indice = manoDedos(["indice"], 0.6, 0.6), puno = manoDedos([], 0.3, 0.3);
  assert.equal(manoQueApunta([puno, indice], ASPECTO), indice);
  assert.equal(manoQueApunta([], ASPECTO), null);
});

test("las respuestas se exportan en CSV para Excel", () => {
  const csv = respuestasCSV([{ fecha: "2026-12-17T10:00:00Z", curso: "1.º", modelo: 'Otro "raro"', proyecto: "No" }]);
  assert.equal(csv, 'fecha;curso;modelo;proyecto\r\n"2026-12-17T10:00:00Z";"1.º";"Otro ""raro""";"No"\r\n');
});
