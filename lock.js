// Tela de bloqueio: pede a senha a cada abertura da nova aba.
// Na primeira vez, cria a senha.
async function startLock() {
  const exists = await Vault.exists();
  const overlay = document.getElementById("lock");
  const form = document.getElementById("lock-form");
  const p1 = document.getElementById("lock-pass");
  const p2 = document.getElementById("lock-pass2");
  const msg = document.getElementById("lock-msg");

  document.getElementById("lock-title").textContent = exists ? "Digite sua senha" : "Crie uma senha";
  p2.hidden = exists;
  p2.required = !exists;
  msg.textContent = exists
    ? ""
    : "Essa senha protege todos os seus dados. Se você esquecer, não há recuperação.";

  return new Promise((resolve) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        if (exists) {
          await Vault.unlock(p1.value);
        } else {
          if (p1.value !== p2.value) throw new Error("As senhas não coincidem.");
          await Vault.setup(p1.value);
        }
        overlay.classList.add("hidden");
        resolve();
      } catch (err) {
        msg.textContent = err.message;
        p1.value = "";
        p2.value = "";
        p1.focus();
      }
    });
    p1.focus();
  });
}
