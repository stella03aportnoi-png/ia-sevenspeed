
import { createClient } from "@supabase/supabase-js";
import { GoogleGenerativeAI } from "@google/generative-ai";

const RULES =
  "https://raw.githubusercontent.com/stella03aportnoi-png/ia-sevenspeed/main/regras.txt";

const MAX_IMAGE_SIZE = 900_000;
const MAX_MESSAGE_LENGTH = 8_000;

const PRIMARY_MODEL = "gemini-3.8-flash";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";

// Verifica se a imagem é válida
function validImage(image) {
  if (!image || typeof image !== "object") return false;

  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

  if (!allowedTypes.includes(image.mimeType)) return false;
  if (typeof image.data !== "string" || !image.data) return false;
  if (image.data.length > MAX_IMAGE_SIZE * 1.4) return false;

  return true;
}

// Prepara a imagem para o Gemini
function imagePart(image) {
  return {
    inlineData: {
      data: image.data,
      mimeType: image.mimeType
    }
  };
}

// Identifica erros temporários
function isTemporaryError(error) {
  const status = Number(
    error?.status ||
    error?.statusCode ||
    error?.response?.status
  );

  return (
    [408, 429, 500, 502, 503, 504].includes(status) ||
    /high demand|overloaded|temporarily unavailable|service unavailable/i.test(
      error?.message || ""
    )
  );
}

// Aguarda antes de tentar novamente
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Executa a solicitação com modelo principal e reserva
async function generateWithFallback({
  apiKey,
  instruction,
  history,
  parts
}) {
  const genAI = new GoogleGenerativeAI(apiKey);
  const models = [PRIMARY_MODEL, FALLBACK_MODEL];

  let lastError;

  for (const modelName of models) {
    const model = genAI.getGenerativeModel({
      model: modelName,
      systemInstruction: instruction
    });

    const chat = model.startChat({ history });

    const maxAttempts = modelName === PRIMARY_MODEL ? 1 : 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        console.log(`Tentando modelo: ${modelName}`);

        const result = await chat.sendMessage(parts);

        console.log(`Resposta gerada por: ${modelName}`);
        return result.response.text();
      } catch (error) {
        lastError = error;

        if (!isTemporaryError(error)) {
          throw error;
        }

        console.warn(
          `Erro temporário no modelo ${modelName}:`,
          error.message
        );

        if (attempt < maxAttempts) {
          const delay = 700 * Math.pow(2, attempt - 1);

          console.log(`Nova tentativa em ${delay}ms.`);
          await wait(delay);
        }
      }
    }

    if (modelName === PRIMARY_MODEL) {
      console.warn(
        "Modelo principal indisponível. Ativando modelo reserva."
      );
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
    // AUTENTICAÇÃO SUPABASE
    const token = (req.headers.authorization || "").replace(
      /^Bearer\s+/i,
      ""
    );

    if (!token) {
      return res.status(401).json({
        error: "Faça login para conversar."
      });
    }

    const supabaseUrl = process.env.SUPABASE_URL;
    const supabaseAnonKey = process.env.SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseAnonKey) {
      return res.status(500).json({
        error: "Configuração do Supabase incompleta na Vercel."
      });
    }

    const db = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    });

    const {
      data: { user },
      error: authError
    } = await db.auth.getUser(token);

    if (authError || !user) {
      return res.status(401).json({
        error: "Sessão inválida. Entre novamente."
      });
    }

    // RECEBE MENSAGEM, HISTÓRICO E IMAGEM
    const {
      message,
      history = [],
      image = null
    } = req.body || {};

    const text =
      typeof message === "string"
        ? message.trim()
        : "";

    if (!text && !image) {
      return res.status(400).json({
        error: "Envie uma mensagem ou imagem."
      });
    }

    if (text.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        error: "A mensagem ultrapassa o limite de 8.000 caracteres."
      });
    }

    if (image && !validImage(image)) {
      return res.status(400).json({
        error:
          "Imagem inválida. Envie JPG, PNG ou WEBP com até 900 KB."
      });
    }

    // VERIFICA A CHAVE DA IA
    const key = process.env.GEMINI_API_KEY;

    if (!key) {
      return res.status(500).json({
        error: "GEMINI_API_KEY não configurada na Vercel."
      });
    }

    // CONTROLE DE USO DIÁRIO
    const { data: quota, error: quotaError } = await db.rpc(
      "consume_seven_ai_daily_quota",
      {
        p_is_image: Boolean(image)
      }
    );

    if (quotaError || !quota) {
      console.error("Erro ao verificar limite diário:", quotaError);

      return res.status(503).json({
        error:
          "Não foi possível verificar seu limite diário. Tente novamente em instantes."
      });
    }

    if (!quota.allowed) {
      const imageLimitReached =
        Boolean(image) &&
        Number(quota.image_analyses_used) >=
          Number(quota.image_limit);

      return res.status(429).json({
        error: imageLimitReached
          ? "Você atingiu o limite de 10 análises de imagem por dia. O limite será renovado à meia-noite."
          : "Você atingiu o limite de 100 mensagens por dia. O limite será renovado à meia-noite.",
        code: imageLimitReached
          ? "DAILY_IMAGE_LIMIT_REACHED"
          : "DAILY_MESSAGE_LIMIT_REACHED",
        usage: {
          messages_used: quota.messages_used,
          message_limit: quota.message_limit,
          image_analyses_used: quota.image_analyses_used,
          image_limit: quota.image_limit,
          resets_at: quota.resets_at
        }
      });
    }

    // CARREGA OS REGULAMENTOS
    const rr = await fetch(RULES);

    if (!rr.ok) {
      throw new Error(
        "Não foi possível carregar a base de regulamentos."
      );
    }

    const rules = await rr.text();

    // INSTRUÇÕES DA SEVEN IA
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

    // ORGANIZA O HISTÓRICO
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

    const formattedHistory = safe.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }]
    }));

    // PREPARA A MENSAGEM
    const parts = [];

    if (image) {
      parts.push(imagePart(image));
    }

    parts.push({
      text: text || "Analise esta imagem, por favor."
    });

    // GERA A RESPOSTA COM FALLBACK AUTOMÁTICO
    const reply = await generateWithFallback({
      apiKey: key,
      instruction,
      history: formattedHistory,
      parts
    });

    return res.status(200).json({
      reply,
      usage: {
        messages_used: quota.messages_used,
        message_limit: quota.message_limit,
        image_analyses_used: quota.image_analyses_used,
        image_limit: quota.image_limit,
        resets_at: quota.resets_at
      }
    });
  } catch (error) {
    console.error("Erro na API Seven IA:", error);

    if (isTemporaryError(error)) {
      return res.status(503).json({
        error:
          "Os modelos de IA estão temporariamente indisponíveis. Aguarde alguns instantes e tente novamente."
      });
    }

    return res.status(500).json({
      error:
        "Erro ao gerar resposta. Verifique a configuração e tente novamente."
    });
  }
}
