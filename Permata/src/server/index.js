import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import { GoogleGenerativeAI } from "@google/generative-ai";
import OpenAI from "openai";

const rootEnvPath = path.resolve(process.cwd(), ".env");
const serverEnvPath = path.resolve(process.cwd(), "src/server/.env");
const envPath = fs.existsSync(serverEnvPath) ? serverEnvPath : rootEnvPath;

dotenv.config({ path: envPath });
console.log(`🚀 Server starting... loaded env from ${envPath}`);

// ================= CHECK API KEY =================
const useOpenAI = process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY !== "your_openai_api_key_here";
const useGemini = process.env.GEMINI_API_KEY;

if (!useOpenAI && !useGemini) {
  console.error("❌ No API key found for OpenAI or Gemini");
  process.exit(1);
}

const app = express();

// 🔥 allow big base64 uploads
app.use(cors({
  origin: "http://localhost:5173",
  methods: ["GET", "POST"],
  allowedHeaders: ["Content-Type"]
}));

app.use(express.json({ limit: "20mb" }));

let genAI, openai;
if (useGemini) {
  genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
}
if (useOpenAI) {
  openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });
}

function createLocalFallbackReply(mood) {
  let suggestion = "Berikut beberapa saran makanan yang biasanya membantu mood kamu:\n";

  if (mood === "Sedih") {
    suggestion += "- Pilih makanan yang mengandung karbohidrat kompleks dan vitamin B, seperti bubur ayam, pisang, atau oatmeal.\n";
    suggestion += "- Minuman hangat seperti teh jahe juga bisa memberi rasa nyaman.\n";
  } else if (mood === "Marah") {
    suggestion += "- Makanan seimbang dengan protein, sayur, dan buah dapat membantu menenangkan perut dan pikiran, misalnya ayam panggang dengan sayuran.\n";
    suggestion += "- Hindari makanan terlalu pedas atau berminyak jika kamu ingin merasa lebih rileks.\n";
  } else if (mood === "Bahagia") {
    suggestion += "- Makanan ringan sehat seperti salad buah, yoghurt, atau kacang-kacangan dapat menjaga energi positif.\n";
    suggestion += "- Saran lain: tetap minum air putih dan pilih camilan dengan serat agar mood tetap stabil.\n";
  } else {
    suggestion += "- Coba makan sesuatu yang hangat dan seimbang, seperti sup sayur atau nasi dengan lauk protein ringan.\n";
  }

  suggestion +=
    "\nCatatan: Saat ini model gambar tidak tersedia atau kuota habis, jadi analisis dilakukan berdasarkan mood saja. Jika model tersedia lagi, system akan mencoba memproses gambar makanan.";
  return suggestion;
}

// = HEALTH CHECK =
app.get("/", (req, res) => {
  res.send("Server is running ✅");
});

// = CHAT ENDPOINT =
app.post("/api/chat", async (req, res) => {
  try {
    const { message } = req.body;

    if (!message) {
      return res.status(400).json({ reply: "Message is required." });
    }

    const model = genAI.getGenerativeModel({
      model: "gemini-pro",
      systemInstruction: `
Kamu adalah Pendamping Dukungan Mental.

Aturan:
- Jangan mendiagnosis kondisi medis atau psikologis.
- Jangan menggantikan peran profesional atau terapi.
- Berikan respons dengan empati dan validasi emosi.
- Jika diperlukan, sarankan mencari bantuan profesional.
- Gunakan bahasa Indonesia yang hangat, lembut, dan suportif.
- Hindari bahasa yang terlalu klinis atau kaku.
`
    });

    const result = await model.generateContent(message);

    const reply = result.response.text();

    res.json({ reply });

  } catch (error) {
    console.error("🔥 CHAT ERROR:", error);
    console.log("Error message:", error.message);
    res.status(500).json({ reply: "AI error occurred." });
  }
});

// ================= MOOD + FILE ANALYZER =================
app.post("/api/mood-food", async (req, res) => {
  const { mood, file } = req.body || {};

  try {
    console.log("📦 BODY RECEIVED:", req.body);

    if (!mood) {
      return res.status(400).json({ reply: "Mood is required." });
    }

    const hasImage = file && file.base64;

    if (!hasImage) {
      const fallbackReply = createLocalFallbackReply(mood);
      return res.json({ reply: fallbackReply });
    }

    let reply;

    // Try OpenAI first if available
    if (useOpenAI) {
      try {
        console.log("🔄 Trying OpenAI GPT-4 Vision...");
        const base64Image = file.base64;
        const mimeType = file.mimeType || "image/jpeg";

        const response = await openai.chat.completions.create({
          model: "gpt-4-vision-preview",
          messages: [
            {
              role: "user",
              content: [
                {
                  type: "text",
                  text: `Mood Pengguna: ${mood}

Analisis gambar makanan yang dilampirkan.

- Identifikasi makanannya
- Jelaskan dampak nutrisinya terhadap mood
- Hubungkan dengan kondisi mood pengguna
- Berikan saran suportif dan praktis

Gunakan bahasa Indonesia yang hangat, suportif, dan tidak menghakimi. Buat respons yang tidak terlalu panjang.`,
                },
                {
                  type: "image_url",
                  image_url: {
                    url: `data:${mimeType};base64,${base64Image}`,
                  },
                },
              ],
            },
          ],
          max_tokens: 500,
        });

        reply = response.choices[0].message.content;
        console.log("✅ OpenAI success");
        return res.json({ reply });
      } catch (openaiError) {
        console.warn("🔥 OpenAI failed:", openaiError.message);
      }
    }

    // Fallback to Gemini if OpenAI failed or not available
    if (useGemini) {
      try {
        console.log("🔄 Trying Gemini...");
        const model = genAI.getGenerativeModel({
          model: "gemini-1.5-flash",
          systemInstruction: `
Kamu adalah AI analis makanan dan mood.

Tugas:
- Berdasarkan mood dan file makanan, identifikasi makanan.
- Jelaskan dampak nutrisi terhadap mood.
- Berikan saran suportif dan praktis.
- Gunakan bahasa Indonesia yang hangat dan tidak menghakimi.
`
        });

        const result = await model.generateContent({
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: `
Mood Pengguna: ${mood}

Analisis file yang dilampirkan.

Jika berupa gambar makanan:
- Identifikasi makanannya
- Jelaskan dampak nutrisinya
- Hubungkan dengan kondisi mood
- Berikan saran suportif

Gunakan bahasa Indonesia yang hangat, suportif, dan tidak menghakimi serta buat yang tidak terlalu panjang.
`,
                },
                {
                  inlineData: {
                    mimeType: file.mimeType || "image/jpeg",
                    data: file.base64,
                  },
                },
              ],
            },
          ],
        });

        reply = result.response.text();
        console.log("✅ Gemini success");
        return res.json({ reply });
      } catch (geminiError) {
        console.warn("🔥 Gemini failed:", geminiError.message);
      }
    }

    // Final fallback
    const localReply = createLocalFallbackReply(mood);
    res.json({ reply: localReply });

  } catch (error) {
    console.error("🔥 MOOD FOOD ERROR:", error);
    const localReply = createLocalFallbackReply(mood);
    res.json({ reply: localReply });
  }
});

// ================= START SERVER =================
const PORT = 5050;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`✅ Server is live on port ${PORT}`);
});