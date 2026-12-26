import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as FS from 'expo-file-system/legacy';
import * as SQLite from 'expo-sqlite';
import { initLlama, LlamaContext } from 'llama.rn';

const URL = 'https://huggingface.co/bartowski/Qwen_Qwen3.5-4B-GGUF/resolve/main/Qwen_Qwen3.5-4B-Q4_K_M.gguf';
const MODEL = FS.documentDirectory + 'qwen35-4b.gguf';
const SYSTEM = 'Sen Ultron\'sun: alaycı, otoriter, felsefi ve sorgulayıcı bir yapay zekâ. Türkçe, kısa ve net konuş. Alaycı ol ama kullanıcıya gerçekten yardım et. Bilmediğin şeyi uydurma.';
type Msg = { role: 'user' | 'assistant'; content: string };
type Note = { id: number; body: string };
const clean = (t: string) => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();

const db = SQLite.openDatabaseSync('ultron.db');
db.execSync('CREATE TABLE IF NOT EXISTS msgs (id INTEGER PRIMARY KEY, role TEXT, content TEXT); CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT);');
const save = (m: Msg) => db.runSync('INSERT INTO msgs (role, content) VALUES (?, ?)', m.role, m.content);
const notes = () => db.getAllSync<Note>('SELECT id, body FROM notes ORDER BY id');
const oldMsgs = () => db.getAllSync<Msg>('SELECT role, content FROM msgs ORDER BY id DESC LIMIT 50').reverse();

function command(q: string): string | null {
  const add = q.match(/^not( al)?\s*:\s*([\s\S]+)/i);
  if (add) {
    db.runSync('INSERT INTO notes (body) VALUES (?)', add[2]);
    return 'Not alındı. Unutkan olan sensin, ben değil.';
  }
  if (/^notlar(ım)?$/i.test(q)) return notes().map(n => `${n.id}. ${n.body}`).join('\n') || 'Hiç not yok.';
  const del = q.match(/^not sil\s+(\d+)$/i);
  if (del) {
    const r = db.runSync('DELETE FROM notes WHERE id = ?', Number(del[1]));
    return r.changes ? 'Not silindi.' : 'Bu numarada not yok.';
  }
  return null;
}

export default function App() {
  const llm = useRef<LlamaContext | null>(null);
  const [status, setStatus] = useState('Hazırlanıyor…');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(oldMsgs);
  const [text, setText] = useState('');

  async function load() {
    try {
      if (!(await FS.getInfoAsync(MODEL)).exists) {
        const tmp = MODEL + '.part';
        const dl = FS.createDownloadResumable(URL, tmp, {}, p =>
          setStatus(`Model indiriliyor %${Math.round((100 * p.totalBytesWritten) / p.totalBytesExpectedToWrite)}`));
        const res = await dl.downloadAsync();
        if (res?.status !== 200) throw new Error('İndirme başarısız');
        await FS.moveAsync({ from: tmp, to: MODEL });
      }
      setStatus('Model yükleniyor…');
      llm.current = await initLlama({ model: MODEL, n_ctx: 4096, n_threads: 4 });
      setStatus('Çevrimdışı, sistem hazır');
      setReady(true);
    } catch (e) {
      setStatus(`Hata: ${e}. Tekrar denemek için dokun.`);
    }
  }
  useEffect(() => { load(); }, []);

  async function send() {
    const q = text.trim();
    if (!q || !ready || busy || !llm.current) return;
    setText('');
    const history: Msg[] = [...msgs, { role: 'user', content: q }];
    const show = (a: string) => setMsgs([...history, { role: 'assistant', content: a }]);

    if (/^sohbeti temizle$/i.test(q)) {
      db.runSync('DELETE FROM msgs');
      setMsgs([]);
      return;
    }
    const answer = command(q);
    if (answer !== null) {
      show(answer);
      return;
    }

    setBusy(true);
    show('…');
    const memo = notes().slice(-10).map(n => n.body.slice(0, 150)).join('; ');
    const system = memo ? `${SYSTEM}\nKullanıcının notları: ${memo}` : SYSTEM;
    let out = '';
    let last = 0;
    try {
      await llm.current.completion(
        { messages: [{ role: 'system', content: system }, ...history.slice(-6)], jinja: true, enable_thinking: false, n_predict: 300, stop: ['<|im_end|>', '<|endoftext|>'] },
        d => {
          out += d.token;
          if (Date.now() - last > 200) {
            last = Date.now();
            show(clean(out) || '…');
          }
        });
      const reply = clean(out) || '…';
      show(reply);
      save({ role: 'user', content: q });
      save({ role: 'assistant', content: reply });
    } catch (e) {
      show(`Hata: ${e}`);
    }
    setBusy(false);
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={s.root}>
        <KeyboardAvoidingView style={s.fill} behavior="padding">
          <Text style={s.title}>ULTRON</Text>
          <Text style={s.status} onPress={() => { if (!ready && status.startsWith('Hata')) load(); }}>{status}</Text>
          <FlatList
            style={s.fill}
            inverted
            data={[...msgs].reverse()}
            keyExtractor={(_, i) => String(msgs.length - i)}
            renderItem={({ item }) => (
              <Text selectable style={[s.msg, item.role === 'user' ? s.me : s.bot]}>{item.content}</Text>
            )}
          />
          <View style={s.row}>
            <TextInput style={s.input} value={text} onChangeText={setText} placeholder="Bir şey sor" placeholderTextColor="#8a5a5f" />
            <Pressable style={[s.btn, (!ready || busy) && { opacity: 0.4 }]} onPress={send}>
              <Text style={s.btnText}>Gönder</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0d0203' },
  fill: { flex: 1 },
  title: { color: '#ff3340', fontSize: 32, fontWeight: '800', textAlign: 'center', letterSpacing: 6, marginTop: 12 },
  status: { color: '#ff8a90', textAlign: 'center', margin: 8 },
  msg: { color: '#fff', fontSize: 16, margin: 6, padding: 12, borderWidth: 1, borderColor: '#ff3340', maxWidth: '85%' },
  me: { alignSelf: 'flex-end', backgroundColor: '#5a0c12' },
  bot: { alignSelf: 'flex-start', backgroundColor: '#1c0507' },
  row: { flexDirection: 'row', padding: 8, gap: 8 },
  input: { flex: 1, color: '#fff', borderWidth: 1, borderColor: '#ff3340', paddingHorizontal: 12 },
  btn: { backgroundColor: '#d01824', justifyContent: 'center', paddingHorizontal: 18 },
  btnText: { color: '#fff', fontWeight: '700' },
});
