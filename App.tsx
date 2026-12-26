import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Pressable, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import * as FS from 'expo-file-system/legacy';
import { initLlama, LlamaContext } from 'llama.rn';

const URL = 'https://huggingface.co/bartowski/Qwen_Qwen3.5-4B-GGUF/resolve/main/Qwen_Qwen3.5-4B-Q4_K_M.gguf';
const MODEL = FS.documentDirectory + 'qwen35-4b.gguf';
const SYSTEM = 'Sen Ultron adlı bir asistansın. Kısa ve net Türkçe cevap ver.';
type Msg = { role: 'user' | 'assistant'; content: string };
const clean = (t: string) => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();

export default function App() {
  const llm = useRef<LlamaContext | null>(null);
  const [status, setStatus] = useState('Hazırlanıyor…');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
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
      llm.current = await initLlama({ model: MODEL, n_ctx: 2048 });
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
    const history: Msg[] = [...msgs, { role: 'user', content: q }];
    setText('');
    setBusy(true);
    let out = '';
    const show = (a: string) => setMsgs([...history, { role: 'assistant', content: a }]);
    show('…');
    try {
      await llm.current.completion(
        { messages: [{ role: 'system', content: SYSTEM }, ...history.slice(-6)], jinja: true, enable_thinking: false, n_predict: 300, stop: ['<|im_end|>', '<|endoftext|>'] },
        d => { out += d.token; show(clean(out) || '…'); });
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
