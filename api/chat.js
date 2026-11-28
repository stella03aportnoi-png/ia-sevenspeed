
import { createClient } from "@supabase/supabase-js";
import { GoogleGenerativeAI } from "@google/generative-ai";

const RULES =
  "https://raw.githubusercontent.com/stella03aportnoi-png/ia-sevenspeed/main/regras.txt";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Método não permitido."
    });
  }

  try {
    const token = (req.headers.authorization || "").replace(
      /^Bearer /,
      ""
    );

    if (!token) {
      return res.status(401).json({
        error: "Faça login para conversar."
      });
    }

    const db = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_ANON_KEY
    );

    const {
      data: { user },
      error
    } = await db.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({
        error: "Sessão inválida. Entre novamente."
      });
    }

    const { message, history = [] } = req.body || {};

    if (typeof message !== "string" || !message.trim()) {
      return res.status(400).json({
        error: "Envie uma mensagem."
      });
    }

    const key = process.env.GEMINI_API_KEY;

    if (!key) {
      return res.status(500).json({
        error: "GEMINI_API_KEY não configurada na Vercel."
      });
    }

    const rr = await fetch(RULES);

    if (!rr.ok) {
      throw Error("Não foi possível carregar a base de regulamentos.");
    }

    const rules = await rr.text();

    const instruction =
      "Você é a Assistente geral da escuderia Seven (STEM Racing). " +
      "Ajude a equipe a construir o melhor carro e documentos possíveis dentro das regras. " +
      "Priorize os regulamentos abaixo para regras, dimensões, penalidades e prazos, " +
      "com rigor nas medidas. Para física, aerodinâmica, materiais ou gestão, " +
      "ensine com conhecimento geral. BASE DE CONHECIMENTO:\n" +
      rules +
      "\nEm dúvidas de regra, cite o artigo (ex.: T3.4); em engenharia, explique o conceito físico.";

    const model = new GoogleGenerativeAI(key).getGenerativeModel({
      model: "gemini-3.8-flash",
      systemInstruction: instruction
    });

    const safe = Array.isArray(history)
      ? history
          .filter(
            (m) =>
              ["user", "assistant"].includes(m.role) &&
              typeof m.content === "string"
          )
          .slice(-20)
      : [];

    while (safe.length && safe[0].role === "assistant") {
      safe.shift();
    }

    const chat = model.startChat({
      history: safe.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }]
      }))
    });

    const result = await chat.sendMessage(message.trim());

    return res.status(200).json({
      reply: result.response.text()
    });

  } catch (e) {
    console.error(e);

    return res.status(500).json({
      error: "Erro ao gerar resposta. Verifique a configuração e tente novamente."
    });
  }
}
