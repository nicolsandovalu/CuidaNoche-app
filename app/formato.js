// Formato de tiempos para la interfaz (puro).

/** "hace 5 s", "hace 3 min", "hace 2 h", "hace 1 d". */
export function haceCuanto(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const dos = (n) => String(n).padStart(2, '0');

/** "mié 10/12 21:05" en hora local. */
export function diaHora(ts) {
  const d = new Date(ts);
  return `${DIAS[d.getDay()]} ${dos(d.getDate())}/${dos(d.getMonth() + 1)} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
}
