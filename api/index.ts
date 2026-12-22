import app from '../server/app.ts';

// Vercel Serverless Function config:
// - 60s timeout for OpenAI transcription / TTS / planning
// - Disable Vercel's default bodyParser so multer & express.json handle raw streams directly
export const config = {
  maxDuration: 60,
  api: {
    bodyParser: false,
  },
};

export default app;
