// Calculadora de ponto: registra entradas e saídas do dia e estima o horário de saída.
//
// Regra: a jornada tem `targetMin` minutos de trabalho e um intervalo de almoço de `lunchMin`.
// - Sem nenhum intervalo ainda: a saída estimada é entrada + jornada + almoço.
//   A sugestão de saída para o almoço fica no meio da jornada.
// - Depois de um intervalo, o almoço já foi feito: a saída é o fim do trabalho restante.

const MIN = 60000;

function computeDay(punches, opts, now = Date.now()) {
  const targetMs = opts.targetMin * MIN;
  const lunchMs = opts.lunchMin * MIN;

  const sorted = [...punches].sort((a, b) => a.time - b.time);
  const intervals = [];
  let openStart = null;

  for (const p of sorted) {
    if (p.type === "in") {
      if (openStart === null) openStart = p.time;
    } else if (openStart !== null) {
      intervals.push([openStart, p.time]);
      openStart = null;
    }
  }

  const doneMs = intervals.reduce((s, [a, b]) => s + (b - a), 0);
  const runningMs = openStart !== null ? Math.max(0, now - openStart) : 0;
  const workedMs = doneMs + runningMs;
  const remainingMs = Math.max(0, targetMs - doneMs);
  const lastOut = intervals.length ? intervals[intervals.length - 1][1] : null;

  const result = {
    workedMs,
    intervals,
    status: "none",         // none | working | out | done
    exitAt: null,           // horário estimado de saída (ms)
    returnAt: null,         // horário sugerido de volta do almoço (ms)
    lunchOutAt: null,       // horário sugerido para sair para o almoço (ms)
  };

  if (openStart !== null) {
    result.status = "working";
    if (intervals.length === 0) {
      // Primeira entrada do dia: ainda vem o almoço.
      result.lunchOutAt = openStart + Math.round(targetMs / 2);
      result.returnAt = result.lunchOutAt + lunchMs;
      result.exitAt = openStart + targetMs + lunchMs;
    } else {
      result.exitAt = openStart + remainingMs;
    }
  } else if (intervals.length > 0) {
    result.status = "out";
    if (remainingMs === 0) {
      result.status = "done";
    } else if (intervals.length === 1) {
      result.returnAt = lastOut + lunchMs;
      result.exitAt = result.returnAt + remainingMs;
    } else {
      result.exitAt = lastOut + remainingMs;
    }
  }

  if (workedMs >= targetMs && openStart === null && intervals.length) result.status = "done";
  return result;
}

if (typeof module !== "undefined") module.exports = { computeDay };
