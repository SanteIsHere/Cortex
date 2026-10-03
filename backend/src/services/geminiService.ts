// import the Google generative AI node package
import { GoogleGenAI } from "@google/genai";

// Retrieve Gemini API key from the user's environment
const apiKey = process.env.GEMINI_API_KEY;

// Handle unset env key gracefully
if (!apiKey) {
  console.warn(
    "WARNING: 'GEMINI_API_KEY' variable is not defined in backend/.env");
}

// Initialize the AI agent - using the api key
const agent = new GoogleGenAI({ apiKey });
