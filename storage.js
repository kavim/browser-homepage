// Dados do dashboard, guardados no cofre criptografado.
// - Listas (tarefas, pontos, notas, favoritos): cada item tem id e updatedAt.
//   Exclusões são "soft delete" (deleted: true) para a sincronização propagar a remoção.
// - Objetos únicos (bloco compartilhado, configurações): o mais recente vence.
const DEFAULT_STATE = {
  tasks: [],
  punches: [],
  notes: [],
  favorites: [],
  pad: { text: "", updatedAt: 0 },
  settings: { targetMin: 480, lunchMin: 70, updatedAt: 0 }
};
const LIST_KEYS = ["tasks", "punches", "notes", "favorites"];
const OBJECT_KEYS = ["pad", "settings"];

const Store = {
  async load() {
    return { ...structuredClone(DEFAULT_STATE), ...(Vault.data.state || {}) };
  },

  async save(state) {
    await Vault.update({ state });
  },

  // Une duas versões do estado.
  merge(local, remote) {
    const out = {};
    for (const key of LIST_KEYS) {
      const map = new Map();
      for (const item of [...(local[key] || []), ...(remote[key] || [])]) {
        const cur = map.get(item.id);
        if (!cur || item.updatedAt > cur.updatedAt) map.set(item.id, item);
      }
      out[key] = [...map.values()];
    }
    for (const key of OBJECT_KEYS) {
      const l = local[key] || DEFAULT_STATE[key];
      const r = remote[key] || DEFAULT_STATE[key];
      out[key] = r.updatedAt > l.updatedAt ? r : l;
    }
    return out;
  }
};
