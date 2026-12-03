
import React, { useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";

const welcome = {
  role: "assistant",
  content: "Olá, escuderia, Sou a IA oficial da Seven. O que vamos construir hoje?"
};

export default function App() {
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

  // Envia mensagem para a IA
  async function send(e) {
    e?.preventDefault();

    const text = input.trim();

    if (!text || sending || !active) return;

    const id = active;

    const prior = messages.filter((message) =>
      ["user", "assistant"].includes(message.role)
    );

    const next = [
      ...messages,
      { role: "user", content: text }
    ];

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

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + currentSession.access_token
        },
        body: JSON.stringify({
          message: text,
          history: prior.slice(-20)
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
      <main className="auth">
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
    <div className="shell">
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
          <span>● ONLINE</span>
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

                <div>{message.content}</div>
              </article>
            ))}

            {sending && (
              <article className="msg assistant">
                <span className="ico">♙</span>

                <div className="muted">
                  Preparando uma resposta…
                </div>
              </article>
            )}

            <div ref={bottom} />
          </div>
        </section>

        <form className="composer" onSubmit={send}>
          <input
            value={input}
            onChange={(e) => T(e.target.value)}
            placeholder="Qual a dúvida sobre o carro ou regras?"
            disabled={sending}
          />

          <button disabled={sending || !input.trim()}>
            ↑
          </button>
        </form>

        {err && <div className="error toast">{err}</div>}
      </main>
    </div>
  );
}
