import OpenAI from 'openai';
console.log('OpenAI import type:', typeof OpenAI);
const client = new OpenAI({ apiKey: 'test' });
console.log('chat type:', typeof client.chat);
console.log('chat keys:', Object.keys(client.chat || {}));
