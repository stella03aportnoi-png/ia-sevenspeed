
import { createClient } from "@supabase/supabase-js";
import { GoogleGenerativeAI } from "@google/generative-ai";

const RULES =
  "https://raw.githubusercontent.com/stella03aportnoi-png/ia-sevenspeed/main/regras.txt";

const MAX_IMAGE_SIZE = 900_000;
const MAX_ATTEMPTS = 4;

// Verifica se a imagem é válida
function validImage(image) {
  if (!image || typeof image !== "object") return false;

  const allowedTypes = [
    "image/jpeg",
    "image/png",
    "image/webp"
  ];

  if (!allowedTypes.includes(image.mimeType)) {
    return false;
  }

  if (typeof image.data !== "string" || !image.data) {
    return false;
  }

  if (image.data.length > MAX_IMAGE_SIZE * 1.4) {
    return false;
  }

  return true;
}

// Converte a imagem para o formato aceito pelo Gemini
function imagePart(image) {
  return {
    inlineData: {
      data: image.data,
      mimeType: image.mimeType
    }
  };
}

// Identifica erros temporários do Google
function isTemporaryError(error) {
  const status = Number(
    error?.status ||
    error?.statusCode ||
    error?.response?.status
  );

  return (
    [429, 500, 502, 503, 504].includes(status) ||
    /high demand|overloaded|temporarily unavailable|service unavailable/i.test(
      error?.message || ""
    )
  );
}

// Aguarda um intervalo antes de tentar novamente
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Executa a solicitação com novas tentativas automáticas
async function sendWithRetry(chat, parts) {
  let lastError;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await chat.sendMessage(parts);
    } catch (error) {
      lastError = error;

      if (!isTemporaryError(error)) {
        throw error;
      }

      if (attempt === MAX_ATTEMPTS) {
        break;
      }

      const delay = 1000 * Math.pow(2, attempt - 1);

      console.warn(
        `Gemini indisponível. Tentativa ${attempt}/${MAX_ATTEMPTS}. Nova tentativa em ${delay}ms.`
      );

      await wait(delay);
    }
  }

  throw lastError;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Método não permitido."
    });
  }

  try {
    // Autenticação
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
      error: authError
    } = await db.auth.getUser(token);

    if (authError || !user) {
      return res.status(401).json({
        error: "Sessão inválida. Entre novamente."
      });
    }

    // Recebe mensagem, histórico e imagem
    const {
      message,
      history = [],
      image = null
    } = req.body || {};

    const text = typeof message === "string"
      ? message.trim()
      : "";

    if (!text && !image) {
      return res.status(400).json({
        error: "Envie uma mensagem ou imagem."
      });
    }

    if (image && !validImage(image)) {
      return res.status(400).json({
        error: "Imagem inválida. Envie JPG, PNG ou WEBP com até 900 KB."
      });
    }

    // Verifica a chave do Gemini
    const key = process.env.GEMINI_API_KEY;

    if (!key) {
      return res.status(500).json({
        error: "GEMINI_API_KEY não configurada na Vercel."
      });
    }

    // Carrega os regulamentos
    const rr = await fetch(RULES);

    if (!rr.ok) {
      throw new Error(
        "Não foi possível carregar a base de regulamentos."
      );
    }

    const rules = await rr.text();

    const instruction =
      "Você é a Assistente geral da escuderia Seven (STEM Racing). " +
      "Ajude a equipe a construir o melhor carro e documentos possíveis dentro das regras. " +
      "Priorize os regulamentos abaixo para regras, dimensões, penalidades e prazos, " +
      "com rigor nas medidas. Para física, aerodinâmica, materiais ou gestão, " +
      "ensine com conhecimento geral. " +
      "Quando receber imagens, analise cuidadosamente o conteúdo visual, " +
      "descreva o que for relevante e deixe claro quando não conseguir identificar algo. " +
      "Não invente medidas, informações ou detalhes que não estejam visíveis. " +
      "BASE DE CONHECIMENTO:\n" +
      rules +
      "\nEm dúvidas de regra, cite o artigo (ex.: T3.4); em engenharia, explique o conceito físico.";

    // Inicializa o Gemini
    const model = new GoogleGenerativeAI(key).getGenerativeModel({
      model: "gemini-3.8-flash",
      systemInstruction: instruction
    });

    // Organiza o histórico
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

    // Prepara o conteúdo enviado ao Gemini
    const parts = [];

    if (image) {
      parts.push(imagePart(image));
    }

    parts.push({
      text: text || "Analise esta imagem, por favor."
    });

    // Envia com tentativas automáticas
    const result = await sendWithRetry(chat, parts);

    return res.status(200).json({
      reply: result.response.text()
    });

  } catch (error) {
    console.error("Erro na API Seven IA:", error);

    if (isTemporaryError(error)) {
      return res.status(503).json({
        error:
          "O Gemini está com alta demanda neste momento. Aguarde alguns instantes e tente novamente."
      });
    }

    return res.status(500).json({
      error:
        "Erro ao gerar resposta. Verifique a configuração e tente novamente."
    });
  }
}
