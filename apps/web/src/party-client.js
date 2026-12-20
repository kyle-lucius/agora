(() => {
  const handlers = new Map();
  let theme,
    themeStyle,
    language,
    cglish,
    port,
    session,
    offset = 0,
    resolve;
  const ready = new Promise((done) => {
    resolve = done;
  });
  function emit(event, data) {
    for (const fn of handlers.get(event) || []) fn(data);
  }
  const client = {
    ready: () => ready,
    get theme() {
      return theme;
    },
    get language() {
      return language;
    },
    t(messages, key, values = {}) {
      for (const locale of [language, 'en', 'zh-CN']) {
        const text = messages[locale]?.[key];
        if (typeof text === 'string') {
          return text.replace(/\{(\w+)\}/g, (token, name) =>
            Object.hasOwn(values, name) ? String(values[name]) : token,
          );
        }
      }
      return key;
    },
    get self() {
      return session?.room.players.find((p) => p.id === (session.watching || session.self));
    },
    get players() {
      return session?.room.players || [];
    },
    get room() {
      return session?.room;
    },
    get isSpectator() {
      return !!session?.watching;
    },
    get isHost() {
      return !!session && session.self === this.players[0].id;
    },
    now: () => Date.now() + offset,
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event).add(fn);
      return () => client.off(event, fn);
    },
    off(event, fn) {
      handlers.get(event)?.delete(fn);
    },
    send(event, data) {
      if (!client.isSpectator) port?.postMessage({ event, data });
    },
  };
  window.AgoraParty = { client };
  function init(e) {
    if (e.source !== parent || !e.ports[0] || e.data !== 'agora-party') return;
    removeEventListener('message', init);
    port = e.ports[0];
    port.onmessage = ({ data }) => {
      if (data.theme) {
        const previous = theme;
        theme = Object.freeze(data.theme);
        const root = document.documentElement;
        root.dataset.theme = theme.mode;
        root.dataset.accent = theme.accent;
        // Keep the game's own custom properties higher in the cascade.
        if (!themeStyle) {
          themeStyle = document.createElement('style');
          document.head.prepend(themeStyle);
        }
        const tokens = Object.entries(data.palette).map(([key, value]) => '--' + key + ':' + value);
        themeStyle.textContent = ':where(:root){color-scheme:' + theme.mode + ';' + tokens.join(';') + '}';
        if (previous && (previous.mode !== theme.mode || previous.accent !== theme.accent))
          emit('themechange', theme);
      } else if (data.language) {
        const previous = language;
        language = data.language;
        document.documentElement.lang = language;
        if (previous && previous !== language) emit('languagechange', language);
      } else if (data.font) {
        if (!cglish) {
          cglish = new FontFace('Cglish', data.font);
          document.fonts.add(cglish);
        }
      } else if (data.room) {
        const old = client.players, previous = session?.watching;
        session = data;
        resolve();
        if (previous && previous !== session.watching) emit('viewchange', client.self);
        for (const p of old) if (!client.players.some((q) => q.id === p.id)) emit('leave', p);
        for (const p of client.players) if (!old.some((q) => q.id === p.id)) emit('join', p);
      } else {
        offset = data.now - Date.now();
        for (const p of data.packets) {
          if (p.view && p.target !== client.self?.id) continue;
          if (!['languagechange', 'themechange', 'viewchange'].includes(p.event)) emit(p.event, p.data);
        }
      }
    };
  }
  addEventListener('message', init);
})();
