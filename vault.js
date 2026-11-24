// Cofre local: todos os dados (notas, tarefas, horas, favoritos, token do calendário)
// ficam criptografados com AES-256-GCM. A chave é derivada da senha com PBKDF2 (600 mil iterações).
// Limite: 5 tentativas erradas a cada 10 minutos.
const Vault = (() => {
  const PBKDF2_ITER = 600000;
  const WINDOW_MS = 10 * 60 * 1000;
  const MAX_FAILS = 5;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  let key = null;
  let data = { state: null, gcal: null };
  let chain = Promise.resolve();

  const toB64 = (bytes) => {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function deriveKey(password, salt) {
    const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: PBKDF2_ITER, hash: "SHA-256" },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function seal(k, obj) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(obj))));
    return { iv: toB64(iv), ct: toB64(ct) };
  }

  async function open(k, box) {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(box.iv) }, k, fromB64(box.ct));
    return JSON.parse(dec.decode(pt));
  }

  async function getVault() {
    return (await browser.storage.local.get("vault")).vault || null;
  }

  return {
    get data() { return data; },

    async exists() {
      return !!(await getVault());
    },

    async setup(password) {
      if (password.length < 10) throw new Error("Use pelo menos 10 caracteres.");
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const k = await deriveKey(password, salt);
      data = { state: null, gcal: null };
      await browser.storage.local.set({
        vault: { salt: toB64(salt), check: await seal(k, "ok"), data: await seal(k, data) }
      });
      key = k;
    },

    async unlock(password) {
      const stored = (await browser.storage.local.get("lockout")).lockout || { fails: [] };
      const now = Date.now();
      const fails = stored.fails.filter((t) => now - t < WINDOW_MS);
      if (fails.length >= MAX_FAILS) {
        const mins = Math.ceil((fails[0] + WINDOW_MS - now) / 60000);
        throw new Error(`Muitas tentativas. Tente novamente em ${mins} min.`);
      }

      const vault = await getVault();
      const k = await deriveKey(password, fromB64(vault.salt));
      try {
        await open(k, vault.check);
      } catch {
        fails.push(now);
        await browser.storage.local.set({ lockout: { fails } });
        const left = MAX_FAILS - fails.length;
        throw new Error(left > 0
          ? `Senha incorreta. Restam ${left} tentativas em 10 min.`
          : "Senha incorreta. Aguarde 10 min.");
      }

      await browser.storage.local.remove("lockout");
      data = await open(k, vault.data);
      key = k;
    },

    // Grava uma alteração no cofre. Operações são enfileiradas para não se atropelarem.
    update(patch) {
      const p = chain.then(async () => {
        data = { ...data, ...patch };
        const vault = await getVault();
        vault.data = await seal(key, data);
        await browser.storage.local.set({ vault });
      });
      chain = p.catch(() => {});
      return p;
    }
  };
})();
