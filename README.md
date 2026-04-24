# Bright Smile Dental Clinic - Voice AI Agent

A production-ready AI voice agent for dental clinics that handles inbound patient calls, books appointments, answers FAQs, and manages dental emergencies.

## Features

- **Voice Call Handling** - AI-powered conversational agent answers calls naturally
- **Appointment Booking** - Captures patient details and books appointments
- **FAQ Handling** - Answers questions about hours, services, and location
- **Emergency Detection** - Identifies urgent dental situations and prioritizes booking
- **Time Range Parsing** - Understands availability like "between 12pm and 3pm"
- **Smart Options** - Offers numbered choices when patients are unsure

## Tech Stack

- **Next.js 15** - Full-stack framework with App Router
- **TypeScript** - Type-safe backend code
- **Groq LLM** - Fast inference for natural conversations (optional)
- **SQLite** - Local database for appointments and patients
- **Web Speech API** - Browser-based speech recognition and synthesis
- **WebRTC** - Real-time voice communication from browser

## Quick Start

```bash
# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Edit .env with your settings

# Start development server
npm run dev
```

Open http://localhost:3000

## Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `GROQ_API_KEY` | Groq API key for LLM | No (uses fallback) |
| `GROQ_MODEL` | Model to use | No |

## Usage

### 1. Voice Call
1. Enter caller phone number
2. Click "Start Call"
3. Allow microphone access
4. Speak naturally with the AI agent
5. Click "End Call" to finish

### 2. Test Mode
1. Enter a Call ID (e.g., TEST-001)
2. Type a message the caller would say
3. Click "Send" to see the agent's response

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | Health check |
| GET | `/api/appointments` | List appointments |
| GET | `/api/calls` | List call logs |
| POST | `/api/call/start` | Start new call |
| POST | `/api/call/turn` | Process voice turn |
| POST | `/api/call/end` | End call |
| POST | `/api/simulate` | Test agent response |
| POST | `/api/clear` | Clear all data |

## Example Usage

```bash
# Test agent response
curl -X POST http://localhost:3000/api/simulate \
  -H "Content-Type: application/json" \
  -d '{"callSid":"TEST-001","fromNumber":"+12145550123","transcript":"I need a tooth pain appointment"}'
```

## Agent Capabilities

- **Book appointments** - Collects name, phone, service, date/time
- **Reschedule** - Finds existing appointments and modifies them
- **FAQ answers** - Clinic hours, services, location
- **Emergency handling** - Detects urgent cases, books ASAP
- **Time ranges** - Parses "between X and Y" for availability

## Deployment

### Vercel
```bash
vercel deploy
```

Add environment variables in Vercel project settings.

### Docker
```bash
docker build -t dental-voice-agent .
docker run -p 3000:3000 dental-voice-agent
```

## Project Structure

```
├── app/
│   ├── page.js           # Main dashboard
│   ├── layout.js         # Root layout
│   └── api/              # API routes
│       ├── call/         # Call handling
│       ├── appointments/ # Appointment CRUD
│       ├── calls/        # Call logs
│       └── simulate/     # Testing endpoint
├── lib/
│   ├── agent.ts          # AI agent logic
│   ├── voiceFlow.ts      # Conversation handling
│   ├── scheduler.ts      # Appointment scheduling
│   ├── clinicProfile.ts  # Clinic configuration
│   └── db.ts             # Database operations
└── data/
    └── clinic.db         # SQLite database
```

## License

MIT