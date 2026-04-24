"use client";

import { useEffect, useRef, useState } from "react";

function Row({ content, meta, tag }) {
  return (
    <div className="row">
      <div>
        {content}
        {tag ? <span className="pill">{tag}</span> : null}
      </div>
      <div className="meta">{meta}</div>
    </div>
  );
}

export default function HomePage() {
  const [appointments, setAppointments] = useState([]);
  const [calls, setCalls] = useState([]);

  const [callerNumber, setCallerNumber] = useState("+12145550123");
  const [callSid, setCallSid] = useState("");
  const [callStatus, setCallStatus] = useState("idle");
  const [webrtcLog, setWebrtcLog] = useState("Ready");

  const [simCallSid, setSimCallSid] = useState("CALL-001");
  const [transcript, setTranscript] = useState("");
  const [simReply, setSimReply] = useState("");
  const [selectedCall, setSelectedCall] = useState(null);

  const localStreamRef = useRef(null);
  const recognitionRef = useRef(null);
  const isProcessingRef = useState(false);
  const isSpeakingRef = useState(false);
  const callActiveRef = useRef(false);

  async function getJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    return res.json();
  }

  async function parseResponseSafely(res) {
    const raw = await res.text();
    if (!raw) return {};
    try {
      return JSON.parse(raw);
    } catch {
      return { error: `Unexpected response: ${raw.slice(0, 140)}` };
    }
  }

  async function refreshDashboard() {
    const [a, c] = await Promise.all([
      getJson("/api/appointments"),
      getJson("/api/calls")
    ]);
    setAppointments(a || []);
    setCalls(c || []);
  }

  useEffect(() => {
    refreshDashboard();
    const id = setInterval(refreshDashboard, 12000);
    return () => clearInterval(id);
  }, []);

  function startRecognitionLoop() {
    if (!recognitionRef.current || !callActiveRef.current) return;
    try {
      recognitionRef.current.start();
    } catch {}
  }

  function stopRecognitionLoop() {
    if (!recognitionRef.current) return;
    try {
      recognitionRef.current.stop();
    } catch {}
  }

  function speakText(text) {
    if (!text) return;
    window.speechSynthesis.cancel();
    stopRecognitionLoop();
    isSpeakingRef.current = true;

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.96;
    utterance.pitch = 1;

    utterance.onend = () => {
      isSpeakingRef.current = false;
      if (callActiveRef.current && !isProcessingRef.current) {
        startRecognitionLoop();
      }
    };

    utterance.onerror = () => {
      isSpeakingRef.current = false;
      if (callActiveRef.current && !isProcessingRef.current) {
        startRecognitionLoop();
      }
    };

    window.speechSynthesis.speak(utterance);
  }

  function setupRecognition(activeCallSid, activeFromNumber) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setWebrtcLog("Speech recognition not supported. Use Chrome.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;

    recognition.onresult = async (event) => {
      if (isSpeakingRef.current) return;

      const segments = [];
      const confidences = [];
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          segments.push(event.results[i][0].transcript);
          confidences.push(Number(event.results[i][0].confidence || 0));
        }
      }

      const finalTranscript = segments.join(" ").trim();
      const avgConfidence = confidences.length
        ? confidences.reduce((sum, c) => sum + c, 0) / confidences.length
        : 1;

      if (!finalTranscript || finalTranscript.length < 3 || isProcessingRef.current) return;
      if (avgConfidence < 0.45) return;

      isProcessingRef.current = true;
      setWebrtcLog(`You: ${finalTranscript}`);

      try {
        const res = await fetch("/api/call/turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            callSid: activeCallSid,
            fromNumber: activeFromNumber,
            transcript: finalTranscript
          })
        });
        const data = await parseResponseSafely(res);
        if (!res.ok) {
          throw new Error(data.error || "Agent request failed");
        }

        setWebrtcLog(`Agent: ${data.reply}`);
        speakText(data.reply || "");

        if (data.action === "close") {
          await endCall();
        }
        refreshDashboard();
      } catch (err) {
        setWebrtcLog(err.message || "Failed to process");
      } finally {
        isProcessingRef.current = false;
      }
    };

    recognition.onerror = (event) => {
      if (callActiveRef.current) {
        setWebrtcLog(`Error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      if (callActiveRef.current && !isSpeakingRef.current) {
        startRecognitionLoop();
      }
    };

    recognitionRef.current = recognition;
    startRecognitionLoop();
  }

  async function startCall() {
    try {
      if (callActiveRef.current) {
        setWebrtcLog("Call already active.");
        return;
      }

      setCallStatus("connecting");
      setWebrtcLog("Starting call...");

      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });
      localStreamRef.current = localStream;

      const activeCallSid = `CALL-${Date.now()}`;
      setCallSid(activeCallSid);

      const startRes = await fetch("/api/call/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callSid: activeCallSid, fromNumber: callerNumber })
      });
      const startData = await parseResponseSafely(startRes);
      if (!startRes.ok) {
        throw new Error(startData.error || "Failed to start");
      }

      callActiveRef.current = true;
      setCallStatus("active");
      setWebrtcLog("Connected. Speak now.");
      speakText(startData.greeting || "Hello, how can I help you?");
      setupRecognition(activeCallSid, callerNumber);
    } catch (err) {
      setCallStatus("error");
      setWebrtcLog(err.message || "Failed to start call");
    }
  }

  async function endCall() {
    callActiveRef.current = false;

    if (recognitionRef.current) {
      recognitionRef.current.onend = null;
      recognitionRef.current.stop();
      recognitionRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }

    if (callSid) {
      await fetch("/api/call/end", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callSid })
      }).catch(() => {});
    }

    window.speechSynthesis.cancel();
    setCallStatus("idle");
    setWebrtcLog("Call ended.");
    refreshDashboard();
  }

  async function runSimulation() {
    if (!transcript.trim()) {
      setSimReply("Enter caller message first.");
      return;
    }

    const res = await fetch("/api/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        callSid: simCallSid,
        fromNumber: callerNumber,
        transcript
      })
    });

    const data = await parseResponseSafely(res);
    if (!res.ok) {
      setSimReply(data.error || "Simulation failed");
      return;
    }

    setSimReply(`${data.reply}`);
    refreshDashboard();
  }

  return (
    <main className="shell">
      <section className="hero">
        <h1>Bright Smile Dental Clinic</h1>
        <p>AI Voice Agent - Production Console</p>
      </section>

      <section className="grid">
        <article className="panel">
          <h2>Voice Agent</h2>
          <div className="controlGrid">
            <input
              placeholder="Phone number"
              value={callerNumber}
              onChange={(e) => setCallerNumber(e.target.value)}
            />
            <button onClick={startCall}>Start Call</button>
            <button className="secondary" onClick={endCall}>End Call</button>
          </div>
          <p className="meta">Call ID: {callSid || "—"}</p>
          <p className="callStatus">{callStatus}</p>
          <div className="response">{webrtcLog}</div>
        </article>

        <article className="panel">
          <h2>Test Agent</h2>
          <div className="controlGrid">
            <input value={simCallSid} onChange={(e) => setSimCallSid(e.target.value)} placeholder="Call ID" />
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              rows={2}
              placeholder="Type caller message..."
            />
            <button onClick={runSimulation}>Send</button>
          </div>
          {simReply && <div className="response" style={{ marginTop: 8 }}>{simReply}</div>}
        </article>
      </section>

      <section className="grid">
        <article className="panel">
          <h2>Appointments</h2>
          {appointments.length ? appointments.slice(0, 10).map((a) => (
            <Row
              key={a.id}
              content={`${a.full_name} - ${a.service_requested || "General"}`}
              meta={`${a.scheduled_datetime || "TBD"} | ${a.status}`}
              tag={a.urgency_level === "high" ? "Urgent" : null}
            />
          )) : <div className="meta">No appointments</div>}
        </article>

        <article className="panel">
          <h2>Call Log</h2>
          {calls.length ? calls.slice(0, 10).map((c) => (
            <div key={c.id} style={{ marginBottom: 8, borderBottom: selectedCall === c.id ? '2px solid #2563eb' : '1px solid #e5e7eb', paddingBottom: 8 }}>
              <div 
                style={{ cursor: 'pointer', padding: 8, borderRadius: 4, backgroundColor: selectedCall === c.id ? '#eff6ff' : '#f9fafb' }}
                onClick={() => setSelectedCall(selectedCall === c.id ? null : c)}
              >
                <div>{c.call_sid}</div>
                <div className="meta">{c.from_number || "Unknown"} | {c.last_transcript ? c.last_transcript.slice(0, 40) + (c.last_transcript.length > 40 ? "..." : "") : "No transcript"}</div>
              </div>
              {selectedCall === c.id && c.state_json && (
                <div style={{ padding: 12, backgroundColor: '#f0fdf4', borderRadius: 4, marginTop: 8, fontSize: 13 }}>
                  <pre style={{ whiteSpace: 'pre-wrap', marginTop: 8, maxHeight: 200, overflow: 'auto' }}>
                    {(() => {
                      try {
                        const state = JSON.parse(c.state_json);
                        return JSON.stringify(state, null, 2);
                      } catch {
                        return c.state_json || "No data";
                      }
                    })()}
                  </pre>
                </div>
              )}
            </div>
          )) : <div className="meta">No calls</div>}
        </article>
      </section>
    </main>
  );
}