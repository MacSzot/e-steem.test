import { connectCamera, connectMicrophone } from './camera.js';
import { Speech, match } from './speech.js';
import { matchesWord, parseDay } from './content.js';

const $ = id => document.getElementById(id);
const statement = $('statement');
const mirror = $('mirror');
let session;
let turnId = 0;

function pause(ms, signal) {
  return new Promise(resolve => {
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    if (signal.aborted) finish();
    else signal.addEventListener('abort', finish, { once: true });
  });
}

function panel(question = '', status = '', actions = []) {
  $('prompt').hidden = !question && !status && !actions.length;
  $('question').textContent = question;
  $('status').textContent = status;
  $('actions').replaceChildren(...actions.map(([label, action]) => {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = action;
    return button;
  }));
}

function display(text = '', kind = '') {
  statement.className = '';
  statement.textContent = text;
  void statement.offsetWidth;
  statement.className = kind;
}

function release(s) {
  s.controller.abort();
  s.speech?.close();
  s.mic?.getTracks().forEach(track => track.stop());
  s.camera?.getTracks().forEach(track => track.stop());
  mirror.srcObject = null;
  mirror.hidden = $('scrim').hidden = true;
  $('exit').hidden = true;
  if (session === s) session = null;
}

function choose(s, question, status, actions) {
  return new Promise(resolve => {
    const signal = s.controller.signal;
    if (signal.aborted) return resolve(null);
    const abort = () => resolve(null);
    signal.addEventListener('abort', abort, { once: true });
    panel(question, status, actions.map(([label, value]) => [label, () => {
      signal.removeEventListener('abort', abort);
      resolve(value);
    }]));
  });
}

async function permission(s, kind) {
  const camera = kind === 'camera';
  const name = camera ? 'camera' : 'microphone';
  const question = camera ? 'For the last ten lines, look at yourself as you speak.' : 'Ready to speak?';
  let status = camera ? 'Your camera preview stays on this device.' : 'Voice audio is sent to OpenAI for transcription.';
  while (!s.controller.signal.aborted) {
    const answer = await choose(s, question, status, [[`Enable ${name}`, true], [`Continue without ${name}`, false]]);
    if (!answer || s.controller.signal.aborted) return;
    panel(question, 'Connecting…');
    try {
      if (camera) {
        mirror.hidden = false;
        const stream = await connectCamera(mirror);
        if (s.controller.signal.aborted) {
          stream.getTracks().forEach(track => track.stop());
          return;
        }
        s.camera = stream;
        $('scrim').hidden = false;
        return;
      }
      const code = window.prompt('Enter your MeRoar™ test access code.') || '';
      if (!code) {
        status = 'A test access code is required for speech feedback.';
        continue;
      }
      const mic = await connectMicrophone();
      if (s.controller.signal.aborted) {
        mic.getTracks().forEach(track => track.stop());
        return;
      }
      s.mic = mic;
      mic.getAudioTracks().forEach(track => { track.enabled = false; });
      const speech = new Speech((id, text, final) => {
        if (!final || s.capture?.id !== id) return;
        s.capture.final = text;
        if (s.capture.expected && match(s.capture.expected, text) >= .8) {
          statement.classList.add('heard');
        }
      }, () => {
        s.voiceFailed = true;
      });
      s.speech = speech;
      await speech.connect(mic, code);
      if (s.controller.signal.aborted) {
        speech.close();
        return;
      }
      s.voiceFailed = false;
      return;
    } catch (error) {
      if (s.controller.signal.aborted) return;
      if (camera) {
        mirror.srcObject = null;
        mirror.hidden = true;
      } else {
        s.speech?.close();
        s.mic?.getTracks().forEach(track => track.stop());
        s.speech = s.mic = null;
      }
      status = camera ? 'Camera unavailable. Try again or continue.' : 'Speech feedback is unavailable. Try again or continue.';
    }
  }
}

function beginVoice(s, expected = '') {
  if (!s.speech || s.voiceFailed) return null;
  const capture = { id: ++turnId, final: null, expected };
  s.capture = capture;
  s.mic.getAudioTracks().forEach(track => { track.enabled = true; });
  s.speech.begin(capture.id, Boolean(expected));
  return capture;
}

function endVoice(s) {
  s.mic?.getAudioTracks().forEach(track => { track.enabled = false; });
  return s.speech?.end();
}

async function wordExercise(s, step) {
  const question = 'Can you name that quality in one word?';
  let status = '';
  const signal = s.controller.signal;
  while (!signal.aborted) {
    display();
    const capture = beginVoice(s);
    if (!capture) {
      await choose(s, question, 'Microphone feedback is unavailable.', [['Continue', false]]);
      return;
    }
    const turn = new AbortController();
    const stop = () => turn.abort();
    signal.addEventListener('abort', stop, { once: true });
    panel(question, status, [['Done speaking', stop], ['Skip', () => {
      capture.skipped = true;
      stop();
    }]]);
    await pause(8000, turn.signal);
    signal.removeEventListener('abort', stop);
    if (signal.aborted) return;
    const heard = endVoice(s);
    if (capture.skipped) return;
    if (heard && !s.voiceFailed) {
      panel(question, 'Checking…');
      const deadline = performance.now() + 5000;
      while (capture.final === null && !signal.aborted && !s.voiceFailed && performance.now() < deadline) {
        await pause(80, signal);
      }
      if (signal.aborted) return;
      if (capture.final && matchesWord(step.word, capture.final)) {
        panel(question);
        display(step.word, 'approved');
        await pause(1400, signal);
        return;
      }
    }
    status = 'Try again in one word.';
    const retry = await choose(s, question, status, [['Try again', true], ['Skip', false]]);
    if (!retry) return;
  }
}

async function run(day) {
  if (session) return;
  const s = { controller: new AbortController() };
  const signal = s.controller.signal;
  session = s;
  $('home').hidden = true;
  $('exit').hidden = false;
  $('progress').textContent = `Day ${day}`;
  panel();
  display();
  try {
    const extension = day === 1 ? 'txt' : 'md';
    const response = await fetch(`content/meroar-day-0${day}-en.${extension}`, { signal, cache: 'no-cache' });
    if (!response.ok) throw Error('Unable to load session content.');
    const { steps, number } = parseDay(day, await response.text());
    statement.style.setProperty('--duration', '10s');
    const readingStarted = performance.now();
    for (const step of steps) {
      if (signal.aborted) return;
      panel();
      if (step.type === 'microphone' || step.type === 'camera') {
        display();
        await permission(s, step.type);
      } else if (step.type === 'word') {
        await wordExercise(s, step);
      } else {
        $('progress').textContent = `Day ${day} · ${step.number}/${number}`;
        const speak = step.type === 'speak';
        display(step.text, speak ? 'speak' : 'fade');
        const capture = speak ? beginVoice(s, step.text) : null;
        await pause(day === 1 ? Math.max(0, readingStarted + step.number * 10000 - performance.now()) : 10000, signal);
        if (signal.aborted) return;
        if (capture) {
          endVoice(s);
          s.capture = null;
        }
      }
    }
    if (signal.aborted) return;
    release(s);
    display('Session complete.');
    panel('', '', [['Choose a session', home]]);
  } catch (error) {
    if (signal.aborted) return;
    release(s);
    display('Unable to start this session.');
    panel('', error.message, [['Choose a session', home]]);
  }
}

function home() {
  if (session) release(session);
  $('progress').textContent = '';
  panel();
  display();
  $('home').hidden = false;
}

$('start').onclick = () => run(Number($('day').value));
$('exit').onclick = home;
window.addEventListener('pagehide', home);
