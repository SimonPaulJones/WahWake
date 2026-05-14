const slotCount = 5;
const lookAheadMs = 80;
const scheduleAheadSeconds = 0.42;

const state = {
  audioContext: null,
  tracks: [],
  isPlaying: false,
  nextLoopTime: 0,
  loopZeroTime: 0,
  schedulerId: null,
  metronomeEnabled: false,
  metronomeSchedulerId: null,
  nextBeatTime: 0,
  nextBeatIndex: 0,
  activeSources: new Set(),
  pendingRecordTrack: null,
  recordingStartTimer: null,
  activeRecorder: null,
  inputMode: "single",
  inputMonitor: null,
  inputStreams: [],
  mediaNodes: [],
  preparedRecordStream: null,
  meterAnimation: null,
  metronomeNodes: []
};

const els = {
  audioStatus: document.querySelector("#audioStatus"),
  statusText: document.querySelector("#statusText"),
  playButton: document.querySelector("#playButton"),
  stopButton: document.querySelector("#stopButton"),
  recordButton: document.querySelector("#recordButton"),
  tempoInput: document.querySelector("#tempoInput"),
  beatsInput: document.querySelector("#beatsInput"),
  barsInput: document.querySelector("#barsInput"),
  metroToggle: document.querySelector("#metroToggle"),
  inputOne: document.querySelector("#inputOne"),
  inputTwo: document.querySelector("#inputTwo"),
  singleInputMode: document.querySelector("#singleInputMode"),
  dualInputMode: document.querySelector("#dualInputMode"),
  refreshDevices: document.querySelector("#refreshDevices"),
  loopLength: document.querySelector("#loopLength"),
  nextAction: document.querySelector("#nextAction"),
  inputMeter: document.querySelector("#inputMeter"),
  metroVisual: document.querySelector("#metroVisual"),
  slots: document.querySelector("#slots"),
  slotTemplate: document.querySelector("#slotTemplate")
};

function makeTrack(index) {
  return {
    index,
    buffer: null,
    muted: false,
    armed: false,
    recording: false,
    volume: 1,
    pan: 0,
    offsetMs: 0,
    slotEl: null,
    canvas: null
  };
}

function getLoopSeconds() {
  const tempo = clamp(Number(els.tempoInput.value) || 96, 40, 240);
  const beats = clamp(Number(els.beatsInput.value) || 4, 1, 12);
  const bars = clamp(Number(els.barsInput.value) || 2, 1, 16);
  return (60 / tempo) * beats * bars;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function formatSeconds(value) {
  return `${value.toFixed(2)}s`;
}

function setStatus(text, mode = "ready") {
  els.statusText.textContent = text;
  els.audioStatus.classList.toggle("ready", mode === "ready");
  els.audioStatus.classList.toggle("recording", mode === "recording");
}

function ensureAudioContext() {
  if (!state.audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    state.audioContext = new AudioContextClass();
  }

  if (state.audioContext.state === "suspended") {
    return state.audioContext.resume().then(() => state.audioContext);
  }

  return Promise.resolve(state.audioContext);
}

function updateLoopReadout() {
  els.loopLength.textContent = `Loop: ${formatSeconds(getLoopSeconds())}`;
  renderMetronomeLights();
}

function getBeatSeconds() {
  const tempo = clamp(Number(els.tempoInput.value) || 96, 40, 240);
  return 60 / tempo;
}

function getBeatsPerBar() {
  return clamp(Number(els.beatsInput.value) || 4, 1, 12);
}

function getBeatsPerLoop() {
  const beats = getBeatsPerBar();
  const bars = clamp(Number(els.barsInput.value) || 2, 1, 16);
  return beats * bars;
}

function renderSlots() {
  els.slots.innerHTML = "";
  state.tracks = Array.from({ length: slotCount }, (_, index) => makeTrack(index));

  state.tracks.forEach((track) => {
    const fragment = els.slotTemplate.content.cloneNode(true);
    const slot = fragment.querySelector(".slot");
    const number = fragment.querySelector(".slot-number");
    const name = fragment.querySelector(".slot-name");
    const armButton = fragment.querySelector(".arm-button");
    const muteButton = fragment.querySelector(".mute-button");
    const removeButton = fragment.querySelector(".remove-button");
    const volume = fragment.querySelector(".volume-slider");
    const pan = fragment.querySelector(".pan-slider");
    const minus = fragment.querySelector(".offset-minus");
    const plus = fragment.querySelector(".offset-plus");

    number.textContent = `Slot ${track.index + 1}`;
    name.textContent = `Loop ${track.index + 1}`;
    track.slotEl = slot;
    track.canvas = fragment.querySelector(".waveform");

    armButton.addEventListener("click", () => armTrack(track.index));
    muteButton.addEventListener("click", () => {
      track.muted = !track.muted;
      drawWaveform(track);
      updateTrackUi(track);
    });
    removeButton.addEventListener("click", () => {
      track.buffer = null;
      track.recording = false;
      track.armed = false;
      drawWaveform(track);
      updateTrackUi(track);
    });
    volume.addEventListener("input", () => {
      track.volume = Number(volume.value);
      updateTrackUi(track);
    });
    pan.addEventListener("input", () => {
      track.pan = Number(pan.value);
      updateTrackUi(track);
    });
    minus.addEventListener("click", () => {
      track.offsetMs = clamp(track.offsetMs - 10, -500, 500);
      updateTrackUi(track);
    });
    plus.addEventListener("click", () => {
      track.offsetMs = clamp(track.offsetMs + 10, -500, 500);
      updateTrackUi(track);
    });

    els.slots.appendChild(fragment);
    drawWaveform(track);
    updateTrackUi(track);
  });
}

function armTrack(index) {
  state.tracks.forEach((track) => {
    track.armed = track.index === index ? !track.armed : false;
    updateTrackUi(track);
  });

  const armed = getArmedTrack();
  els.nextAction.textContent = armed
    ? `Slot ${armed.index + 1} armed. Record captures one full loop.`
    : "Arm a slot, then record one loop.";
}

function getArmedTrack() {
  return state.tracks.find((track) => track.armed);
}

function updateTrackUi(track) {
  const slot = track.slotEl;
  const muteButton = slot.querySelector(".mute-button");
  const armButton = slot.querySelector(".arm-button");
  const stateText = slot.querySelector(".sample-state");
  const timeText = slot.querySelector(".sample-time");
  const offset = slot.querySelector(".offset-value");

  slot.classList.toggle("armed", track.armed);
  slot.classList.toggle("muted", track.muted);
  slot.classList.toggle("recording", track.recording);
  muteButton.textContent = track.muted ? "Muted" : "On";
  armButton.textContent = track.armed ? "Armed" : "Arm";
  offset.textContent = `${track.offsetMs} ms`;

  if (track.recording) {
    stateText.textContent = "Recording";
  } else if (track.buffer) {
    stateText.textContent = track.muted ? "Sample muted" : "Sample ready";
  } else {
    stateText.textContent = "Empty";
  }

  timeText.textContent = track.buffer ? formatSeconds(track.buffer.duration) : "0.00s";
}

function drawWaveform(track) {
  const canvas = track.canvas;
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#0b0d0c";
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = "#343a35";
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();

  if (!track.buffer) {
    ctx.fillStyle = "#303630";
    ctx.font = "700 18px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("empty", width / 2, height / 2 + 7);
    return;
  }

  const data = track.buffer.getChannelData(0);
  const step = Math.ceil(data.length / width);
  const amp = height / 2 - 10;

  ctx.fillStyle = track.muted ? "#6f6243" : "#e6b64e";
  for (let x = 0; x < width; x += 1) {
    let min = 1;
    let max = -1;

    for (let i = 0; i < step; i += 1) {
      const value = data[x * step + i] || 0;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }

    const top = (1 + min) * amp + 10;
    const bottom = (1 + max) * amp + 10;
    ctx.fillRect(x, top, 1, Math.max(1, bottom - top));
  }
}

function scheduleLoop(loopStart) {
  state.tracks.forEach((track) => scheduleTrack(track, loopStart));

  if (state.pendingRecordTrack !== null && !state.activeRecorder) {
    const track = state.tracks[state.pendingRecordTrack];
    state.pendingRecordTrack = null;
    startRecordingAt(track, loopStart, getLoopSeconds());
  }
}

function scheduleTrack(track, loopStart) {
  if (!track.buffer || track.muted || track.recording) {
    return;
  }

  const audio = state.audioContext;
  const offsetSeconds = track.offsetMs / 1000;
  let startTime = loopStart + offsetSeconds;
  let bufferOffset = 0;
  const loopSeconds = getLoopSeconds();

  if (startTime < audio.currentTime) {
    bufferOffset = audio.currentTime - startTime;
    startTime = audio.currentTime + 0.005;
  }

  if (bufferOffset >= loopSeconds) {
    return;
  }

  const source = audio.createBufferSource();
  const gain = audio.createGain();
  const panner = audio.createStereoPanner();

  source.buffer = track.buffer;
  source.loop = true;
  source.loopStart = 0;
  source.loopEnd = Math.min(track.buffer.duration, loopSeconds);
  gain.gain.value = track.volume;
  panner.pan.value = track.pan;
  source.connect(gain).connect(panner).connect(audio.destination);
  trackSource(source);

  source.start(startTime, bufferOffset % source.loopEnd);
  source.stop(loopStart + loopSeconds);
}

function trackSource(source, collection = null) {
  state.activeSources.add(source);
  if (collection) {
    collection.push(source);
  }
  source.addEventListener("ended", () => {
    state.activeSources.delete(source);
    if (collection) {
      const index = collection.indexOf(source);
      if (index !== -1) {
        collection.splice(index, 1);
      }
    }
  }, { once: true });
}

function stopSources(sources) {
  sources.forEach((source) => {
    try {
      source.stop(0);
    } catch (error) {
      // Already-stopped nodes throw; they will be removed by their ended event.
    }
    try {
      source.disconnect();
    } catch (error) {
      // A disconnected source is fine here.
    }
  });
}

function stopAllScheduledAudio() {
  stopSources(state.activeSources);
  state.activeSources.clear();
  state.metronomeNodes = [];
}

function stopScheduledMetronome() {
  stopSources(state.metronomeNodes);
  state.metronomeNodes.forEach((source) => state.activeSources.delete(source));
  state.metronomeNodes = [];
}

function scheduleMetronomeBeat(time, beatIndex) {
  const audio = state.audioContext;
  const beats = getBeatsPerBar();
  const accent = beatIndex % beats === 0;
  const osc = audio.createOscillator();
  const gain = audio.createGain();

  osc.frequency.value = accent ? 1320 : 880;
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(accent ? 0.34 : 0.18, time + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
  osc.connect(gain).connect(audio.destination);
  trackSource(osc, state.metronomeNodes);
  osc.start(time);
  osc.stop(time + 0.07);
}

function scheduleBeatLight(time, beatIndex) {
  const audio = state.audioContext;
  const delayMs = Math.max(0, (time - audio.currentTime) * 1000);
  window.setTimeout(() => pulseBeatLight(beatIndex), delayMs);
}

function pulseBeatLight(beatIndex) {
  if (!state.isPlaying) {
    return;
  }

  const lights = [...els.metroVisual.querySelectorAll(".beat-light")];
  const loopBeat = beatIndex % Math.max(1, getBeatsPerLoop());

  lights.forEach((light) => {
    const index = Number(light.dataset.beatIndex);
    light.classList.toggle("active", index === loopBeat);
  });
  els.metroToggle.classList.add("beat");

  window.setTimeout(() => {
    lights.forEach((light) => light.classList.remove("active"));
    els.metroToggle.classList.remove("beat");
  }, 110);
}

function renderMetronomeLights() {
  const beats = getBeatsPerBar();
  const bars = clamp(Number(els.barsInput.value) || 2, 1, 16);
  els.metroVisual.innerHTML = "";

  for (let bar = 0; bar < bars; bar += 1) {
    const group = document.createElement("span");
    group.className = "bar-light-group";
    group.setAttribute("aria-label", `Bar ${bar + 1}`);

    for (let beat = 0; beat < beats; beat += 1) {
      const light = document.createElement("span");
      light.className = `beat-light${beat === 0 ? " accent" : ""}`;
      light.dataset.beatIndex = String(bar * beats + beat);
      group.appendChild(light);
    }

    els.metroVisual.appendChild(group);
  }
}

function getNextBeatFromTransport() {
  const audio = state.audioContext;
  const beatSeconds = getBeatSeconds();
  const now = audio.currentTime;

  if (!state.loopZeroTime) {
    return {
      time: now + 0.04,
      index: 0
    };
  }

  const elapsed = Math.max(0, now - state.loopZeroTime);
  const nextIndex = Math.floor(elapsed / beatSeconds) + 1;
  return {
    time: state.loopZeroTime + nextIndex * beatSeconds,
    index: nextIndex
  };
}

function startMetronomeScheduler() {
  if (state.metronomeSchedulerId || !state.audioContext) {
    return;
  }

  const next = getNextBeatFromTransport();
  state.nextBeatTime = next.time;
  state.nextBeatIndex = next.index;
  state.metronomeSchedulerId = window.setInterval(metronomeTick, lookAheadMs);
  metronomeTick();
}

function stopMetronomeScheduler() {
  window.clearInterval(state.metronomeSchedulerId);
  state.metronomeSchedulerId = null;
  state.nextBeatTime = 0;
  state.nextBeatIndex = 0;
  stopScheduledMetronome();
  els.metroToggle.classList.remove("beat");
  els.metroVisual.querySelectorAll(".beat-light").forEach((light) => light.classList.remove("active"));
}

function metronomeTick() {
  if (!state.audioContext) {
    return;
  }

  const audio = state.audioContext;
  while (state.nextBeatTime < audio.currentTime + scheduleAheadSeconds) {
    scheduleBeatLight(state.nextBeatTime, state.nextBeatIndex);
    if (state.metronomeEnabled) {
      scheduleMetronomeBeat(state.nextBeatTime, state.nextBeatIndex);
    }
    state.nextBeatTime += getBeatSeconds();
    state.nextBeatIndex = (state.nextBeatIndex + 1) % getBeatsPerLoop();
  }
}

async function toggleMetronome() {
  state.metronomeEnabled = !state.metronomeEnabled;
  els.metroToggle.setAttribute("aria-pressed", String(state.metronomeEnabled));

  if (state.isPlaying) {
    await ensureAudioContext();
    if (state.metronomeEnabled) {
      stopMetronomeScheduler();
      startMetronomeScheduler();
    } else {
      stopScheduledMetronome();
    }
  }
}

function schedulerTick() {
  const audio = state.audioContext;
  while (state.nextLoopTime < audio.currentTime + scheduleAheadSeconds) {
    scheduleLoop(state.nextLoopTime);
    state.nextLoopTime += getLoopSeconds();
  }
}

async function startTransport() {
  const audio = await ensureAudioContext();
  if (state.isPlaying) {
    return;
  }

  state.isPlaying = true;
  state.nextLoopTime = audio.currentTime + 0.12;
  state.loopZeroTime = state.nextLoopTime;
  state.schedulerId = window.setInterval(schedulerTick, lookAheadMs);
  schedulerTick();
  startMetronomeScheduler();
  els.playButton.classList.add("active");
  setStatus("Playing", "ready");
}

function stopTransport() {
  state.isPlaying = false;
  window.clearInterval(state.schedulerId);
  state.schedulerId = null;
  state.pendingRecordTrack = null;
  state.loopZeroTime = 0;
  window.clearTimeout(state.recordingStartTimer);
  state.recordingStartTimer = null;
  stopMetronomeScheduler();
  stopAllScheduledAudio();
  if (state.activeRecorder?.state === "recording") {
    state.activeRecorder.stop();
  }
  els.playButton.classList.remove("active");
  els.recordButton.classList.remove("pending", "active");
  els.nextAction.textContent = "Stopped. Arm a slot, then record one loop.";
  setStatus("Stopped", "ready");
}

function getSupportedMimeType() {
  const choices = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4"
  ];

  return choices.find((type) => window.MediaRecorder && MediaRecorder.isTypeSupported(type)) || "";
}

async function buildRecordingStream() {
  const audio = await ensureAudioContext();
  cleanupInputGraph();

  const deviceIds = [els.inputOne.value];
  if (state.inputMode === "dual" && els.inputTwo.value && els.inputTwo.value !== els.inputOne.value) {
    deviceIds.push(els.inputTwo.value);
  }

  const destination = audio.createMediaStreamDestination();
  const analyser = audio.createAnalyser();
  analyser.fftSize = 512;

  for (let index = 0; index < deviceIds.length; index += 1) {
    const deviceId = deviceIds[index];
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false
      }
    });

    const source = audio.createMediaStreamSource(stream);
    const gain = audio.createGain();
    const pan = audio.createStereoPanner();

    gain.gain.value = deviceIds.length > 1 ? 0.72 : 1;
    pan.pan.value = deviceIds.length > 1 ? (index === 0 ? -0.45 : 0.45) : 0;
    source.connect(gain).connect(pan).connect(destination);
    source.connect(analyser);

    state.inputStreams.push(stream);
    state.mediaNodes.push(source, gain, pan);
  }

  state.mediaNodes.push(destination, analyser);
  state.inputMonitor = analyser;
  startMeter();
  state.preparedRecordStream = destination.stream;
  return destination.stream;
}

function cleanupInputGraph() {
  state.inputStreams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
  state.inputStreams = [];
  state.mediaNodes.forEach((node) => {
    if (typeof node.disconnect === "function") {
      try {
        node.disconnect();
      } catch (error) {
        // Nodes may already be disconnected after a device permission change.
      }
    }
  });
  state.mediaNodes = [];
  state.inputMonitor = null;
  state.preparedRecordStream = null;
}

function startMeter() {
  if (state.meterAnimation) {
    cancelAnimationFrame(state.meterAnimation);
  }

  const data = new Uint8Array(512);
  const draw = () => {
    if (!state.inputMonitor) {
      els.inputMeter.style.width = "3%";
      return;
    }

    state.inputMonitor.getByteTimeDomainData(data);
    let sum = 0;
    for (const value of data) {
      const centered = (value - 128) / 128;
      sum += centered * centered;
    }

    const rms = Math.sqrt(sum / data.length);
    els.inputMeter.style.width = `${clamp(rms * 420, 0, 100)}%`;
    state.meterAnimation = requestAnimationFrame(draw);
  };

  draw();
}

async function queueRecording() {
  const track = getArmedTrack();
  if (!track) {
    els.nextAction.textContent = "Choose one slot with Arm before recording.";
    return;
  }

  if (!navigator.mediaDevices || !window.MediaRecorder) {
    els.nextAction.textContent = "This browser cannot record audio. Use a current Chromium, Firefox, or Safari build.";
    return;
  }

  await ensureAudioContext();
  try {
    await buildRecordingStream();
  } catch (error) {
    els.nextAction.textContent = `Input unavailable: ${error.message}`;
    setStatus("Input error", "ready");
    cleanupInputGraph();
    return;
  }

  state.pendingRecordTrack = track.index;
  els.recordButton.classList.add("pending");
  els.nextAction.textContent = `Recording slot ${track.index + 1} at the next loop start.`;

  if (!state.isPlaying) {
    await startTransport();
  }
}

async function startRecordingAt(track, loopStart, duration) {
  const audio = state.audioContext;
  const delayMs = Math.max(0, (loopStart - audio.currentTime) * 1000);

  state.recordingStartTimer = window.setTimeout(async () => {
    state.recordingStartTimer = null;
    try {
      const stream = state.preparedRecordStream || await buildRecordingStream();
      const mimeType = getSupportedMimeType();
      const chunks = [];
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      track.recording = true;
      state.activeRecorder = recorder;
      els.recordButton.classList.remove("pending");
      els.recordButton.classList.add("active");
      setStatus(`Recording slot ${track.index + 1}`, "recording");
      updateTrackUi(track);

      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) {
          chunks.push(event.data);
        }
      });

      recorder.addEventListener("stop", async () => {
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          const arrayBuffer = await blob.arrayBuffer();
          const decoded = await audio.decodeAudioData(arrayBuffer);
          track.buffer = decoded;
          track.armed = false;
          track.recording = false;
          drawWaveform(track);
          updateTrackUi(track);
          els.nextAction.textContent = `Slot ${track.index + 1} captured.`;
          setStatus(state.isPlaying ? "Playing" : "Ready", "ready");
        } catch (error) {
          track.recording = false;
          updateTrackUi(track);
          els.nextAction.textContent = `Could not decode recording: ${error.message}`;
          setStatus("Recording failed", "ready");
        } finally {
          state.activeRecorder = null;
          els.recordButton.classList.remove("active", "pending");
          cleanupInputGraph();
        }
      });

      recorder.start();
      window.setTimeout(() => {
        if (recorder.state === "recording") {
          recorder.stop();
        }
      }, duration * 1000);
    } catch (error) {
      track.recording = false;
      updateTrackUi(track);
      state.activeRecorder = null;
      els.recordButton.classList.remove("active", "pending");
      els.nextAction.textContent = `Input unavailable: ${error.message}`;
      setStatus("Input error", "ready");
      cleanupInputGraph();
    }
  }, delayMs);
}

async function refreshDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    els.nextAction.textContent = "Audio input selection is not available in this browser.";
    return;
  }

  try {
    const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    permissionStream.getTracks().forEach((track) => track.stop());
  } catch (error) {
    els.nextAction.textContent = `Microphone permission needed: ${error.message}`;
  }

  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter((device) => device.kind === "audioinput");
  const previousA = els.inputOne.value;
  const previousB = els.inputTwo.value;

  [els.inputOne, els.inputTwo].forEach((select) => {
    select.innerHTML = "";
    if (inputs.length === 0) {
      const option = document.createElement("option");
      option.value = "";
      option.textContent = "No audio inputs found";
      select.appendChild(option);
      return;
    }

    inputs.forEach((device, index) => {
      const option = document.createElement("option");
      option.value = device.deviceId;
      option.textContent = device.label || `Input ${index + 1}`;
      select.appendChild(option);
    });
  });

  if (previousA) els.inputOne.value = previousA;
  if (previousB) els.inputTwo.value = previousB;
  if (!els.inputTwo.value && inputs[1]) {
    els.inputTwo.value = inputs[1].deviceId;
  }

  els.nextAction.textContent = inputs.length > 0
    ? `${inputs.length} input${inputs.length === 1 ? "" : "s"} available.`
    : "No input devices detected.";
}

function setInputMode(mode) {
  state.inputMode = mode;
  els.singleInputMode.classList.toggle("active", mode === "single");
  els.dualInputMode.classList.toggle("active", mode === "dual");
  els.nextAction.textContent = mode === "dual"
    ? "Dual Mix records Input A and Input B into the armed slot."
    : "Single mode records Input A into the armed slot.";
}

function bindEvents() {
  els.playButton.addEventListener("click", startTransport);
  els.stopButton.addEventListener("click", stopTransport);
  els.recordButton.addEventListener("click", queueRecording);
  els.refreshDevices.addEventListener("click", refreshDevices);
  els.metroToggle.addEventListener("click", toggleMetronome);
  els.singleInputMode.addEventListener("click", () => setInputMode("single"));
  els.dualInputMode.addEventListener("click", () => setInputMode("dual"));

  [els.tempoInput, els.beatsInput, els.barsInput].forEach((input) => {
    input.addEventListener("change", () => {
      input.value = String(clamp(Number(input.value), Number(input.min), Number(input.max)));
      updateLoopReadout();
      if (state.isPlaying) {
        stopMetronomeScheduler();
        startMetronomeScheduler();
      }
      els.nextAction.textContent = state.isPlaying
        ? "Timing changes apply to newly scheduled loops."
        : "Timing updated.";
    });
  });

  window.addEventListener("keydown", (event) => {
    if (event.target.matches("input, select, button")) {
      return;
    }

    if (event.code === "Space") {
      event.preventDefault();
      state.isPlaying ? stopTransport() : startTransport();
    }

    if (event.code === "KeyR") {
      event.preventDefault();
      queueRecording();
    }

    const number = Number(event.key);
    if (number >= 1 && number <= slotCount) {
      armTrack(number - 1);
    }
  });
}

function init() {
  renderSlots();
  renderMetronomeLights();
  bindEvents();
  updateLoopReadout();
  setStatus("Ready. Click Refresh Inputs or Record to grant mic access.", "ready");

  if (navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
  }
}

init();
