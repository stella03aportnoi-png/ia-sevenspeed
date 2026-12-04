
import React, { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

// Prepara e comprime imagens antes do envio
async function prepareImage(file) {
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

  if (!allowedTypes.includes(file.type)) {
    throw new Error("Envie uma imagem JPG, PNG ou WEBP.");
  }

  const bitmap = await createImageBitmap(file);

  try {
    const sizes = [1600, 1400, 1200, 1000];
    const qualities = [0.82, 0.72, 0.62];

    for (const maxSize of sizes) {
      const scale = Math.min(
        1,
        maxSize / Math.max(bitmap.width, bitmap.height)
      );

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);

      const context = canvas.getContext("2d");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      for (const quality of qualities) {
        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", quality)
        );

        if (!blob) continue;

        if (blob.size <= 900_000) {
          const dataUrl = await new Promise((resolve, reject) => {
            const reader = new FileReader();

            reader.onload = () => resolve(reader.result);
            reader.onerror = () =>
              reject(new Error("Não foi possível ler a imagem."));

            reader.readAsDataURL(blob);
          });

          return {
            data: dataUrl.split(",")[1],
            mimeType: "image/jpeg",
            preview: dataUrl
          };
        }
      }
    }

    throw new Error(
      "A imagem ficou muito grande. Tente selecionar uma imagem menor."
    );
  } finally {
    bitmap.close();
  }
}

const welcome = {
  role: "assistant",
  content: "Olá, escuderia, Sou a IA oficial da Seven. O que vamos construir hoje?"
};

export default function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("sevenspeed-theme") || "dark";
    } catch {
      return "dark";
    }
  });

  // Idioma das respostas da IA
  const [language, setLanguage] = useState(() => {
    try {
      return localStorage.getItem("sevenspeed-language") || "auto";
    } catch {
      return "auto";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("sevenspeed-theme", theme);
    } catch {
      // A interface continua funcionando mesmo se o armazenamento estiver indisponível.
    }
  }, [theme]);

  // Salva a preferência de idioma
  useEffect(() => {
    try {
      localStorage.setItem("sevenspeed-language", language);
    } catch {
      // O aplicativo continua funcionando mesmo sem armazenamento.
    }
  }, [language]);

  function toggleTheme() {
    setTheme((current) => current === "dark" ? "light" : "dark");
  }

  const [session, S] = useState(null);
  const [email, E] = useState("");
  const [password, P] = useState("");
  const [mode, M] = useState("login");
  const [err, Q] = useState("");
  const [busy, B] = useState(false);
  const [items, I] = useState([]);
  const [active, A] = useState(null);
  const [messages, H] = useState([welcome]);
  const [input, T] = useState("");
  const [sending, D] = useState(false);

  // Estados para renomear conversas
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState("");
  const [renaming, setRenaming] = useState(false);

  // Estados para imagens
  const [selectedImage, setSelectedImage] = useState(null);
  const imageInput = useRef(null);

  const bottom = useRef(null);

  // Verifica a sessão do usuário
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      S(data.session);
    });

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      S(newSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Carrega as conversas do usuário
  useEffect(() => {
    let cancelled = false;

    async function init() {
      if (!session) {
        I([]);
        A(null);
        H([welcome]);
        setSelectedImage(null);
        return;
      }

      try {
        const { data, error } = await supabase
          .from("conversations")
          .select("id,title,updated_at")
          .order("updated_at", { ascending: false });

        if (cancelled) return;
        if (error) throw error;

        I(data || []);

        if (data?.length) {
          const {
            data: conversation,
            error: openError
          } = await supabase
            .from("conversations")
            .select("id,title,messages")
            .eq("id", data[0].id)
            .single();

          if (cancelled) return;
          if (openError) throw openError;

          A(conversation.id);

          H(
            Array.isArray(conversation.messages) &&
            conversation.messages.length
              ? conversation.messages
              : [welcome]
          );
        } else {
          const {
            data: created,
            error: createError
          } = await supabase
            .from("conversations")
            .insert({
              user_id: session.user.id,
              title: "Nova conversa",
              messages: [welcome]
            })
            .select("id,title,updated_at")
            .single();

          if (cancelled) return;
          if (createError) throw createError;

          I([created]);
          A(created.id);
          H([welcome]);
        }
      } catch (error) {
        if (!cancelled) {
          Q("Erro ao carregar conversas: " + error.message);
        }
      }
    }

    init();

    return () => {
      cancelled = true;
    };
  }, [session]);

  // Mantém a conversa na última mensagem
  useEffect(() => {
    if (bottom.current) {
      bottom.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, sending]);

  // Abre uma conversa existente
  async function open(id) {
    const { data, error } = await supabase
      .from("conversations")
      .select("id,title,messages")
      .eq("id", id)
      .single();

    if (error) {
      Q("Erro ao abrir conversa: " + error.message);
      return;
    }

    A(id);
    H(data.messages?.length ? data.messages : [welcome]);
    setSelectedImage(null);
    Q("");
  }

  // Cria uma nova conversa
  async function create() {
    if (!session) return;

    const { data, error } = await supabase
      .from("conversations")
      .insert({
        user_id: session.user.id,
        title: "Nova conversa",
        messages: [welcome]
      })
      .select("id,title,updated_at")
      .single();

    if (error) {
      Q("Não foi possível criar conversa: " + error.message);
      return;
    }

    I((previous) => [data, ...previous]);
    A(data.id);
    H([welcome]);
    setSelectedImage(null);
    Q("");
  }

  // Salva o histórico sem sobrescrever títulos personalizados
  async function save(id, all) {
    const first =
      all.find((message) => message.role === "user")?.content ||
      "Nova conversa";

    const currentTitle = items.find(
      (item) => item.id === id
    )?.title;

    const title =
      currentTitle && currentTitle !== "Nova conversa"
        ? currentTitle
        : first.length > 45
          ? first.slice(0, 45) + "…"
          : first;

    const updatedAt = new Date().toISOString();

    const { error } = await supabase
      .from("conversations")
      .update({
        title,
        messages: all,
        updated_at: updatedAt
      })
      .eq("id", id);

    if (error) {
      Q("Falha ao salvar histórico: " + error.message);
    }

    I((previous) =>
      previous
        .map((item) =>
          item.id === id
            ? { ...item, title, updated_at: updatedAt }
            : item
        )
        .sort(
          (a, b) =>
            new Date(b.updated_at) - new Date(a.updated_at)
        )
    );
  }

  // Seleciona e prepara uma imagem
  async function handleImageChange(e) {
    const file = e.target.files?.[0];

    if (!file) return;

    try {
      Q("");
      const prepared = await prepareImage(file);
      setSelectedImage(prepared);
    } catch (error) {
      Q(error.message);
    }

    e.target.value = "";
  }

  // Envia mensagem e imagem para a IA
  async function send(e) {
    e?.preventDefault();

    const text = input.trim();
    const imageToSend = selectedImage;

    if ((!text && !imageToSend) || sending || !active) return;

    const id = active;
    const messageText = text || "Analise esta imagem, por favor.";

    const prior = messages.filter((message) =>
      ["user", "assistant"].includes(message.role)
    );

    const userMessage = {
      role: "user",
      content: messageText,
      ...(imageToSend
        ? {
            image: {
              data: imageToSend.data,
              mimeType: imageToSend.mimeType,
              preview: imageToSend.preview
            }
          }
        : {})
    };

    const next = [...messages, userMessage];

    H(next);
    T("");
    D(true);
    Q("");

    try {
      const {
        data: { session: currentSession }
      } = await supabase.auth.getSession();

      if (!currentSession) {
        throw new Error("Sua sessão expirou. Entre novamente.");
      }

      // Mantém o histórico textual para o contexto da IA
      const historyForApi = prior.slice(-20).map((message) => ({
        role: message.role,
        content: message.content
      }));

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + currentSession.access_token
        },
        body: JSON.stringify({
          message: messageText,
          image: imageToSend
            ? {
                data: imageToSend.data,
                mimeType: imageToSend.mimeType
              }
            : null,
          history: historyForApi,
          language: language
        })
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Erro ao consultar a IA"
        );
      }

      const all = [
        ...next,
        { role: "assistant", content: result.reply }
      ];

      H(all);
      setSelectedImage(null);
      await save(id, all);
    } catch (error) {
      H((previous) => [
        ...previous,
        {
          role: "assistant",
          content:
            "Não consegui responder agora. " + error.message
        }
      ]);
    } finally {
      D(false);
    }
  }

  // Login e cadastro com e-mail
  async function auth(e) {
    e.preventDefault();
    B(true);
    Q("");

    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: location.origin
          }
        });

        if (error) throw error;

        Q("Cadastro criado. Confira seu e-mail para confirmar a conta.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password
        });

        if (error) throw error;
      }
    } catch (error) {
      Q(error.message);
    } finally {
      B(false);
    }
  }

  // Login com Google
  async function google() {
    B(true);
    Q("");

    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: location.origin
      }
    });

    if (error) {
      Q(error.message);
      B(false);
    }
  }

  // Renomeia uma conversa
  async function rename(id) {
    const title = editingTitle.trim();

    if (!title) {
      Q("O título não pode ficar vazio.");
      return;
    }

    setRenaming(true);
    Q("");

    try {
      const { error } = await supabase
        .from("conversations")
        .update({ title })
        .eq("id", id);

      if (error) throw error;

      I((previous) =>
        previous.map((item) =>
          item.id === id ? { ...item, title } : item
        )
      );

      setEditingId(null);
      setEditingTitle("");
    } catch (error) {
      Q("Erro ao renomear conversa: " + error.message);
    } finally {
      setRenaming(false);
    }
  }

  // Exclui uma conversa
  async function remove(id) {
    if (!confirm("Excluir esta conversa?")) return;

    const { error } = await supabase
      .from("conversations")
      .delete()
      .eq("id", id);

    if (error) {
      Q(error.message);
      return;
    }

    const rest = items.filter((item) => item.id !== id);

    I(rest);

    if (id === active) {
      A(null);
      H([welcome]);
      setSelectedImage(null);

      if (rest.length) {
        await open(rest[0].id);
      } else {
        await create();
      }
    }
  }

  // Tela de login
  if (!session) {
    return (
      <main className="auth app" data-theme={theme}>
        <button
          className="theme-toggle auth-theme-toggle"
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"}
        >
          {theme === "dark" ? "☀️ Modo claro" : "🌙 Modo escuro"}
        </button>

        <section className="authbox">
          <div className="car">🏎️</div>

          <h1>IA Oficial Escuderia Seven</h1>

          <p>
            Entre para conversar com a assistente da escuderia.
          </p>

          <form onSubmit={auth}>
            <label>
              E-mail
              <input
                type="email"
                value={email}
                onChange={(e) => E(e.target.value)}
                required
                placeholder="seuemail@exemplo.com"
              />
            </label>

            <label>
              Senha
              <input
                type="password"
                value={password}
                onChange={(e) => P(e.target.value)}
                minLength="6"
                required
                placeholder="Mínimo de 6 caracteres"
              />
            </label>

            <button className="primary" disabled={busy}>
              {mode === "login" ? "Entrar" : "Criar conta"}
            </button>
          </form>

          <div className="or">ou</div>

          <button
            className="google"
            onClick={google}
            disabled={busy}
          >
            G　Continuar com Google
          </button>

          <p className="switch">
            {mode === "login"
              ? "Ainda não tem conta?"
              : "Já tem uma conta?"}

            {" "}

            <button
              onClick={() => {
                M(mode === "login" ? "signup" : "login");
                Q("");
              }}
            >
              {mode === "login" ? "Criar cadastro" : "Entrar"}
            </button>
          </p>

          {err && <p className="error">{err}</p>}
        </section>
      </main>
    );
  }

  // Interface principal
  return (
    <div className="shell app" data-theme={theme}>
      <aside className="side">
        <div className="brand">
          🏎️ <b>SEVENSPEED</b>
        </div>

        <button className="new" onClick={create}>
          ＋ Nova conversa
        </button>

        <small>SUAS CONVERSAS</small>

        <nav>
          {items.map((conversation) => (
            <div
              className={
                "item " +
                (active === conversation.id ? "chosen" : "")
              }
              key={conversation.id}
            >
              {editingId === conversation.id ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    rename(conversation.id);
                  }}
                >
                  <input
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    autoFocus
                    maxLength={60}
                    disabled={renaming}
                  />

                  <button type="submit" disabled={renaming}>
                    ✓
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setEditingTitle("");
                    }}
                    disabled={renaming}
                  >
                    ×
                  </button>
                </form>
              ) : (
                <>
                  <button onClick={() => open(conversation.id)}>
                    {conversation.title}
                  </button>

                  <button
                    className="rename"
                    title="Renomear conversa"
                    onClick={() => {
                      setEditingId(conversation.id);
                      setEditingTitle(conversation.title);
                    }}
                  >
                    ✎
                  </button>
                </>
              )}

              <button
                className="x"
                onClick={() => remove(conversation.id)}
              >
                ×
              </button>
            </div>
          ))}
        </nav>

        <div className="profile">
          <span>
            {session.user.email?.[0]?.toUpperCase()}
          </span>

          <small>{session.user.email}</small>

          <button onClick={() => supabase.auth.signOut()}>
            Sair
          </button>
        </div>
      </aside>

      <main className="main">
        <header>
          Assistente oficial da escuderia

          <div className="header-actions">
            <span>● ONLINE</span>

            {/* Seletor de idioma */}
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Idioma das respostas"
              disabled={sending}
              style={{
                padding: "8px 10px",
                borderRadius: "8px",
                border: "1px solid var(--border)",
                background: "var(--panel)",
                color: "inherit",
                cursor: "pointer"
              }}
            >
              <option value="auto">🌐 Automático</option>
              <option value="pt">🇧🇷 Português</option>
              <option value="en">🇺🇸 English</option>
            </select>

            <button
              className="theme-toggle"
              type="button"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Ativar modo claro" : "Ativar modo escuro"}
            >
              {theme === "dark" ? "☀️ Modo claro" : "🌙 Modo escuro"}
            </button>
          </div>
        </header>

        <section className="conversation">
          <div className="inner">
            <h1>🏎️ IA Oficial Escuderia Seven</h1>

            <p className="intro">
              Sou a IA da escuderia Seven, estou aqui para te ajudar!
            </p>

            {messages.map((message, index) => (
              <article
                className={"msg " + message.role}
                key={index}
              >
                <span className="ico">
                  {message.role === "assistant" ? "♙" : "●"}
                </span>

                <div>
                  {message.image?.preview && (
                    <img
                      src={message.image.preview}
                      alt="Imagem enviada na conversa"
                      style={{
                        display: "block",
                        maxWidth: "100%",
                        width: "320px",
                        maxHeight: "260px",
                        objectFit: "contain",
                        borderRadius: "12px",
                        marginBottom: "10px"
                      }}
                    />
                  )}

                  {message.content && (
                    <div>{message.content}</div>
                  )}
                </div>
              </article>
            ))}

            {sending && (
              <article className="msg assistant">
                <span className="ico">♙</span>

                <div className="muted">
                  Analisando sua mensagem…
                </div>
              </article>
            )}

            <div ref={bottom} />
          </div>
        </section>

        {selectedImage && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              padding: "10px",
              margin: "0 16px 10px",
              background: "#20232b",
              borderRadius: "12px"
            }}
          >
            <img
              src={selectedImage.preview}
              alt="Prévia da imagem"
              style={{
                width: "75px",
                height: "75px",
                objectFit: "cover",
                borderRadius: "8px"
              }}
            />

            <span style={{ color: "white", flex: 1 }}>
              Imagem pronta para enviar
            </span>

            <button
              type="button"
              onClick={() => setSelectedImage(null)}
              disabled={sending}
              title="Remover imagem"
            >
              ×
            </button>
          </div>
        )}

        <form className="composer" onSubmit={send}>
          <input
            ref={imageInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleImageChange}
            style={{ display: "none" }}
          />

          <button
            type="button"
            onClick={() => imageInput.current?.click()}
            disabled={sending}
            title="Anexar imagem"
          >
            📎
          </button>

          <input
            value={input}
            onChange={(e) => T(e.target.value)}
            placeholder="Qual a dúvida sobre o carro ou regras?"
            disabled={sending}
          />

          <button
            disabled={sending || (!input.trim() && !selectedImage)}
          >
            ↑
          </button>
        </form>

        {err && <div className="error toast">{err}</div>}
      </main>
    </div>
  );
}
