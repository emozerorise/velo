const status = document.getElementById('status');
const code = document.getElementById('code');
const connect = document.getElementById('connect');
const disconnect = document.getElementById('disconnect');
const startTest = document.getElementById('start-test');
const stopTest = document.getElementById('stop-test');
const speakerNames = document.getElementById('speaker-names');
const openBot = document.getElementById('open-bot');
const openBotButton = document.getElementById('open-bot-button');
const botSession = document.getElementById('bot-session');
const botInstructions = document.getElementById('bot-instructions');
const startBot = document.getElementById('start-bot');
const stopBot = document.getElementById('stop-bot');
const captionTurns = document.getElementById('caption-turns');
const otherModes = document.getElementById('other-modes');

async function refresh() {
  const { mode, names, rows, botRoom } = await chrome.runtime.sendMessage({ type: 'status' });
  const observing = mode === 'bot';
  const testing = mode === 'names';
  const paired = mode === 'paired';
  otherModes.hidden = Boolean(botRoom);
  openBot.hidden = Boolean(botRoom);
  openBotButton.disabled = testing || paired;
  botSession.hidden = !botRoom;
  botInstructions.hidden = observing;
  startBot.hidden = observing;
  startBot.disabled = observing;
  stopBot.disabled = !botRoom;
  captionTurns.hidden = !observing || !rows.length;
  captionTurns.replaceChildren(...rows.slice(-15).map(({ speaker, text }) => {
    const item = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = speaker;
    item.append(name, document.createElement('br'), text);
    return item;
  }));
  captionTurns.scrollTop = captionTurns.scrollHeight;
  startTest.disabled = testing || paired;
  stopTest.disabled = !testing;
  connect.disabled = testing || paired;
  disconnect.disabled = !paired;
  code.disabled = testing || paired;
  speakerNames.hidden = !testing || !names.length;
  speakerNames.replaceChildren(...names.map(name => {
    const item = document.createElement('li');
    item.textContent = name;
    return item;
  }));
  if (observing) {
    status.textContent = rows.length ? `ผู้พูดล่าสุด ${rows.at(-1).speaker}` : 'รอคำบรรยายสดจาก Meet';
  } else if (botRoom) {
    status.textContent = `แท็บบอท ${botRoom}`;
  } else if (testing) {
    status.textContent = names.length ? `พบผู้พูด ${names.length} ชื่อ` : 'รอชื่อผู้พูดจากคำบรรยายสดในแท็บ Meet นี้';
  } else {
    status.textContent = paired ? 'เชื่อมต่อกับแท็บ Meet แล้ว' : 'ยังไม่ได้เชื่อมต่อ';
  }
}

function showError() {
  status.textContent = 'ติดต่อส่วนขยายไม่ได้ ลองเปิดหน้าต่างนี้ใหม่';
}

async function run(message) {
  try {
    const result = await chrome.runtime.sendMessage(message);
    await refresh();
    if (!result.ok) {
      status.textContent = result.message;
    } else if (message.type === 'pair') {
      code.value = '';
    }
  } catch {
    showError();
  }
}

document.getElementById('pair').addEventListener('submit', event => {
  event.preventDefault();
  connect.disabled = true;
  void run({ type: 'pair', code: code.value });
});
openBot.addEventListener('submit', event => {
  event.preventDefault();
  openBotButton.disabled = true;
  void run({ type: 'open-bot', url: document.getElementById('meet-url').value });
});
startBot.addEventListener('click', () => {
  startBot.disabled = true;
  void run({ type: 'start-bot' });
});
stopBot.addEventListener('click', () => { void run({ type: 'stop-bot' }); });
startTest.addEventListener('click', () => {
  startTest.disabled = true;
  void run({ type: 'start-test' });
});
for (const button of [disconnect, stopTest]) {
  button.addEventListener('click', () => { void run({ type: 'unpair' }); });
}
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'session') void refresh().catch(showError);
});
await refresh().catch(showError);
