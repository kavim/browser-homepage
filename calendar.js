// Google Calendar via OAuth (implicit flow) usando browser.identity.
// O token fica guardado dentro do cofre criptografado.
const Calendar = {
  redirectUrl() {
    return browser.identity.getRedirectURL();
  },

  async connect() {
    if (CONFIG.GOOGLE_CLIENT_ID.startsWith("COLE_AQUI")) {
      throw new Error("Configure o GOOGLE_CLIENT_ID em config.js.");
    }
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", CONFIG.GOOGLE_CLIENT_ID);
    url.searchParams.set("response_type", "token");
    url.searchParams.set("redirect_uri", this.redirectUrl());
    url.searchParams.set("scope", "https://www.googleapis.com/auth/calendar.readonly");

    const result = await browser.identity.launchWebAuthFlow({ url: url.toString(), interactive: true });
    const params = new URLSearchParams(new URL(result).hash.slice(1));
    const token = params.get("access_token");
    const expiresIn = parseInt(params.get("expires_in") || "3600", 10);
    if (!token) throw new Error("Não foi possível obter o token do Google.");

    await Vault.update({ gcal: { token, expires: Date.now() + expiresIn * 1000 } });
  },

  // Eventos dos próximos 7 dias, ou null se não estiver conectado.
  async upcoming() {
    const gcal = Vault.data.gcal;
    if (!gcal || gcal.expires <= Date.now()) return null;

    const params = new URLSearchParams({
      timeMin: new Date().toISOString(),
      timeMax: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: "15"
    });
    const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
      headers: { Authorization: `Bearer ${gcal.token}` }
    });
    if (r.status === 401) {
      await Vault.update({ gcal: null });
      return null;
    }
    if (!r.ok) throw new Error(`Google Calendar respondeu ${r.status}`);
    const data = await r.json();
    return data.items || [];
  }
};
