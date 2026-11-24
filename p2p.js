// Conexão P2P (WebRTC) com criptografia de ponta a ponta.
//
// Camadas de proteção:
// 1. DTLS do WebRTC (criptografia do canal de transporte).
// 2. Chave de sessão própria: ECDH P-256 efêmero (troca de chaves nova a cada conexão,
//    dá sigilo mesmo que uma chave vaze depois), misturada com a "senha de pareamento"
//    via HKDF. Sem a senha de pareamento, quem interceptar o código não consegue descriptografar.
// 3. Cada mensagem (nomes, notas, favoritos, pedaços de arquivo) é cifrada com AES-256-GCM
//    e autenticada, então qualquer alteração é detectada.
// O código copiado/colado contém só chaves públicas e endereços de rede, nunca segredos.
const P2P = (() => {
  const RTC_CONFIG = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };
  const CHUNK = 64 * 1024;
  const MAX_BUFFER = 4 * 1024 * 1024;
  const PBKDF2_ITER = 600000;
  const T_JSON = 0;
  const T_CHUNK = 1;
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  let pc = null;
  let channel = null;
  let incoming = null;
  let ecdhPair = null;
  let sessionKey = null;
  let verified = false;
  let keyReady = null;
  let resolveKey = null;
  let inQ = Promise.resolve();
  let outQ = Promise.resolve();

  const h = {
    onStatus() {},
    onState() {},
    onFile() {},
    onProgress() {}
  };

  const toB64 = (bytes) => {
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  };
  const fromB64 = (s) => Uint8Array.from(atob(s.replace(/\s/g, "")), (c) => c.charCodeAt(0));
  const encodeCode = (obj) => toB64(enc.encode(JSON.stringify(obj)));
  const decodeCode = (code) => JSON.parse(dec.decode(fromB64(code)));

  function resetKey() {
    keyReady = new Promise((r) => (resolveKey = r));
    sessionKey = null;
    verified = false;
  }

  function newPeer() {
    if (pc) pc.close();
    resetKey();
    pc = new RTCPeerConnection(RTC_CONFIG);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState !== "connected") h.onStatus(pc.connectionState);
    };
    pc.ondatachannel = (e) => attach(e.channel);
    return pc;
  }

  // Espera a coleta de endereços terminar, para o código já conter tudo.
  function waitForIce(peer) {
    return new Promise((resolve) => {
      if (peer.iceGatheringState === "complete") return resolve();
      const done = () => {
        if (peer.iceGatheringState === "complete") {
          peer.removeEventListener("icegatheringstatechange", done);
          resolve();
        }
      };
      peer.addEventListener("icegatheringstatechange", done);
      setTimeout(resolve, 10000);
    });
  }

  // Par de chaves ECDH efêmero. Retorna a chave pública (base64, formato raw).
  async function newEcdh() {
    ecdhPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
    return toB64(new Uint8Array(await crypto.subtle.exportKey("raw", ecdhPair.publicKey)));
  }

  // Monta a chave de sessão: ECDH (segredo compartilhado) + senha de pareamento.
  async function deriveSession(remoteB64, pass) {
    const remote = await crypto.subtle.importKey(
      "raw", fromB64(remoteB64), { name: "ECDH", namedCurve: "P-256" }, false, []
    );
    const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: remote }, ecdhPair.privateKey, 256);

    const passBase = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
    const passBits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: enc.encode("p2p-dashboard/pairing/v1"), iterations: PBKDF2_ITER, hash: "SHA-256" },
      passBase,
      256
    );

    const ikm = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
    sessionKey = await crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: passBits, info: enc.encode("p2p-dashboard/session/v1") },
      ikm,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    resolveKey();
  }

  // Cifra: [iv 12 bytes][AES-GCM(tipo 1 byte + conteúdo)]
  async function seal(type, bytes) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new Uint8Array(bytes.length + 1);
    plain[0] = type;
    plain.set(bytes, 1);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, sessionKey, plain));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv, 0);
    out.set(ct, 12);
    return out.buffer;
  }

  async function open(buf) {
    const b = new Uint8Array(buf);
    const pt = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, sessionKey, b.subarray(12))
    );
    return { type: pt[0], body: pt.subarray(1) };
  }

  // Fila de envio: garante que mensagens e arquivos saiam em ordem.
  function out(task) {
    const p = outQ.then(task);
    outQ = p.catch(() => {});
    return p;
  }

  function sendHello() {
    out(async () => channel.send(await seal(T_JSON, enc.encode(JSON.stringify({ type: "hello" })))))
      .catch(() => {});
  }

  function attach(ch) {
    channel = ch;
    channel.binaryType = "arraybuffer";
    channel.bufferedAmountLowThreshold = MAX_BUFFER / 2;
    channel.onopen = () => keyReady.then(sendHello);
    channel.onclose = () => {
      verified = false;
      h.onStatus("closed");
    };
    channel.onmessage = (e) => {
      inQ = inQ
        .then(() => handleIncoming(e.data))
        .catch(() => {
          // Falha ao descriptografar: senha de pareamento diferente ou dado adulterado.
          verified = false;
          h.onStatus("wrong-pass");
          if (channel) channel.close();
        });
    };
    if (channel.readyState === "open") keyReady.then(sendHello);
  }

  async function handleIncoming(buf) {
    await keyReady;
    const { type, body } = await open(buf);

    if (type === T_CHUNK) {
      if (!incoming) return;
      const copy = body.slice();
      incoming.chunks.push(copy);
      incoming.received += copy.byteLength;
      h.onProgress("recv", incoming.name, incoming.received / incoming.size);
      return;
    }

    const msg = JSON.parse(dec.decode(body));
    switch (msg.type) {
      case "hello":
        // Se o hello descriptografa, as duas máquinas têm a mesma senha de pareamento.
        verified = true;
        h.onStatus("connected");
        break;
      case "state":
        h.onState(msg.state);
        break;
      case "file-start":
        incoming = { name: msg.name, size: msg.size, chunks: [], received: 0 };
        break;
      case "file-end":
        if (incoming) {
          h.onFile(incoming.name, new Blob(incoming.chunks));
          incoming = null;
        }
        break;
    }
  }

  function ready() {
    return !!channel && channel.readyState === "open" && verified;
  }

  // Máquina A: gera o código de oferta (com a chave pública ECDH).
  async function createOffer(pass) {
    newPeer();
    attach(pc.createDataChannel("transfer"));
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await waitForIce(pc);
    const ecdh = await newEcdh();
    return encodeCode({
      kind: "offer",
      desc: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
      ecdh
    });
  }

  // Máquina B recebe a oferta e devolve a resposta.
  // Máquina A recebe a resposta e conclui (retorna null).
  async function applyCode(code, pass) {
    if (!pass || pass.length < 8) throw new Error("Senha de pareamento com pelo menos 8 caracteres.");
    const msg = decodeCode(code.trim());

    if (msg.kind === "offer") {
      newPeer();
      const ecdh = await newEcdh();
      await pc.setRemoteDescription(msg.desc);
      await deriveSession(msg.ecdh, pass);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await waitForIce(pc);
      return encodeCode({
        kind: "answer",
        desc: { type: pc.localDescription.type, sdp: pc.localDescription.sdp },
        ecdh
      });
    }

    if (msg.kind === "answer") {
      if (!pc || !ecdhPair) throw new Error("Gere primeiro um código nesta máquina.");
      await pc.setRemoteDescription(msg.desc);
      await deriveSession(msg.ecdh, pass);
      return null;
    }

    throw new Error("Código inválido.");
  }

  function sendState(state) {
    if (!ready()) return;
    out(async () => channel.send(await seal(T_JSON, enc.encode(JSON.stringify({ type: "state", state })))))
      .catch(() => {});
  }

  function sendFile(blob, name, onProgress) {
    if (!ready()) return Promise.reject(new Error("Não há conexão verificada entre as máquinas."));
    return out(async () => {
      channel.send(await seal(T_JSON, enc.encode(JSON.stringify({ type: "file-start", name, size: blob.size }))));
      for (let off = 0; off < blob.size; off += CHUNK) {
        while (channel.bufferedAmount > MAX_BUFFER) {
          await new Promise((r) => channel.addEventListener("bufferedamountlow", r, { once: true }));
        }
        const bytes = new Uint8Array(await blob.slice(off, off + CHUNK).arrayBuffer());
        channel.send(await seal(T_CHUNK, bytes));
        if (onProgress) onProgress(Math.min(off + CHUNK, blob.size) / blob.size);
      }
      channel.send(await seal(T_JSON, enc.encode(JSON.stringify({ type: "file-end", name }))));
    });
  }

  return {
    on(handlers) { Object.assign(h, handlers); },
    createOffer,
    applyCode,
    sendState,
    sendFile,
    ready
  };
})();
