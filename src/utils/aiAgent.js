import { GoogleGenerativeAI } from '@google/generative-ai';

const genAI = new GoogleGenerativeAI(import.meta.env.VITE_GEMINI_API_KEY);

export const analyzeProductImage = async (file) => {
  try {
    const base64Data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => resolve(reader.result.split(',')[1]);
      reader.onerror = (err) => reject(err);
    });

    const imagePart = {
      inlineData: {
        data: base64Data,
        mimeType: file.type || 'image/jpeg',
      },
    };

    // Use fast flash model with JSON mode configured
    const model = genAI.getGenerativeModel({ 
      model: "gemini-2.5-flash",
      generationConfig: {
        responseMimeType: "application/json",
      }
    });

    const prompt = `
      You are a precise data-entry assistant for a wholesale B2B platform.
      Examine this raw product image and extract the product details printed on the label/packaging.
      Return ONLY a JSON object matching this schema:
      {
        "name": string (product name or empty string),
        "retail": number (retail price or 0),
        "ws": number (wholesale price or 0),
        "bulk": number (bulk price or 0),
        "cartonSize": number (pieces per master carton or 0),
        "category": string (deduced category based on image),
        "tagsInput": string (comma-separated relevant tags)
      }
    `;

    const result = await model.generateContent([prompt, imagePart]);
    const responseText = result.response.text();
    return JSON.parse(responseText.trim());

  } catch (error) {
    console.error("AI Agent Extraction Failed:", error);
    return null;
  }
};