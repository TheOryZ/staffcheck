# staffcheck — Tasarım

Tarih: 2026-12-25 · Durum: onay bekliyor · Kaynak brief: `Desktop/staffcheck_open_source_agent_prompt.md`

İngilizce asıl doküman: `2026-12-25-staffcheck-design.md` (ikisi arasında fark olursa İngilizce olan geçerlidir).

## 1. Amaç ve neden

AI kodlama ajanlarıyla çalışan geliştiriciler "anlama borcu" biriktirir: kod testlerden geçer, ama geliştirici (a) kendi onayladığı kararların ve (b) ajanın tek başına verdiği sessiz mikro kararların (bellek içi cache, sabit yazılmış timeout, yutulan exception, güvenlik varsayılanları) zihinsel modelini kaybeder.

`staffcheck`, **açık kaynak** (MIT), sıfır bağımlılıklı bir Node.js CLI'ıdır. Karar telemetrisini LLM çağırmadan pasif olarak kaydeder. İstendiğinde herhangi bir ajan sakin, 3 dakikalık bir "Staff Engineer" check-in'i yapar ve sonunda PR özeti, Micro-ADR ve isteğe bağlı 2 sayfalık PDF brief üretir.

Yazar bunu herkese açık yayınlamak istiyor. Bu yüzden README, test ve katkı dokümanlarının kalitesi kod kadar önemlidir.

## 2. Hedefler / hedef olmayanlar / anti-hedefler

Hedefler
- Yakalama bedavadır: LLM yok, ağ yok, olay başına <50 ms, ajanı asla bloklamaz.
- Check-in 3 dakikada işe yarar (en fazla 4 tur).
- Kod, ilk günden platformdan bağımsız yazılır.

Hedef olmayanlar (faz 1)
- Cursor ve Antigravity adaptörleri (faz 2).
- Doğrulanmış macOS/Linux desteği (faz 2: CI matrisi; kod zaten platformdan bağımsız yazılır).
- Herhangi bir GUI, sunucu veya bulut bileşeni.

Anti-hedefler (çalışsa bile başarısızlık sayılır)
- Sınav gibi hissettirmek ("yanlış cevap", puanlar).
- Kullanıcının reposunu kirletmek veya loglara sır/dosya içeriği sızdırmak.
- Ajan oturumunu ya da git akışını çökertmek veya yavaşlatmak.

## 3. Fazlama (karar verildi)

**Faz 1 (bu build, Windows 10/11'de doğrulanır):** çekirdek CLI, `claude-code` adaptörü, `generic-git` adaptörü, i18n `en`+`tr`, Micro-ADR, HTML + headless PDF export, tam `node --test` paketi.
**Faz 2:** GitHub Actions matrisiyle macOS/Linux doğrulaması, `antigravity` adaptörü, `cursor` adaptörü, gerçek örneklerle genişletilmiş CONTRIBUTING rehberi.

## 4. Kısıtlar (brief'ten, değişmedi)

Yalnızca Node 20+ yerleşik modülleri, ESM, bash/jq yok. `log` komutu bozuk stdin, git olmaması veya I/O hatasında fail-open (`exit 0`) çalışır. Durum `~/.staffcheck/projects/<repo>-<8hash>/` altında tutulur; kullanıcı reposuna, açık export isteği dışında `docs/adr/` haricinde hiçbir şey yazılmaz. Sırlar asla saklanmaz. Tüm çıktı metinleri i18n üzerinden gelir.

## 5. Değerlendirilen yaklaşımlar

| | Ne | Bedeli |
|---|---|---|
| **A (seçildi)** | Dikey dilim: faz 1'de çekirdek + claude-code + generic-git | Bütün akış en iyi bildiğimiz hook sistemiyle uçtan uca kanıtlanır; Cursor kullanıcıları faz 2'ye kadar generic-git kullanır |
| B | Faz 1'e Cursor'ı da ekle | Daha geniş kitle, ama Cursor hook formatının önce doğrulanması gerekir; daha yavaş |
| C | Yalnızca çekirdek + generic-git | En hızlı, ama otomatik sessiz karar yakalama kaybolur; ürünün ayırt edici özelliği eksik kalır |

Yazarın seçimi: **A**, Cursor ve Antigravity faz 2'de.

## 6. Repo yapısı

Brief §3'teki gibi; faz 1'de `adapters/cursor.mjs`, `adapters/antigravity.mjs` ve testleri hariç (registry ileride eklemeye yer bırakır). Faz 1'de yalnızca windows-latest üzerinde çalışan `.github/workflows/ci.yml` eklenir; matris faz 2'de genişler.

## 7. CLI yüzeyi (faz 1)

`install`, `uninstall`, `init`, `disable`, `log`, `collect`, `mark-done`, `export` komutları brief §4A'daki gibidir. Faz 1'de `--agent` yalnızca `claude-code|git|all` kabul eder; `cursor`/`antigravity` yerelleştirilmiş bir "sonraki sürümde gelecek" mesajı verir ve `exit 0` ile çıkar.

## 8. JSON sözleşmeleri (brief'in onaylanmasını istediği kısım)

### 8.1 NormalizedEvent (JSONL satırı)
```json
{ "ts":"ISO-8601Z", "adapter":"claude-code", "type":"session_start|hitl_decision|plan_approved|file_touch|compact_snapshot|session_end|commit",
  "session_id":"string", "branch":"string", "head_sha":"7+ karakter", "data":{} }
```
`data` türe göre (hepsi temizlenmiş, her string en fazla 200 karakter):
- `session_start`: `{ base_sha }`
- `hitl_decision`: `{ question, options:[string], chosen }`
- `plan_approved`: `{ plan_summary }`
- `file_touch`: `{ path, tool, is_dependency_file:boolean }` (içerik asla yok)
- `compact_snapshot` / `session_end`: `{ turns, files_touched }`
- `commit`: `{ message_first_line }`

### 8.2 `collect` çıktısı (stdout, ≤ ~28 KB)
```json
{
  "schema_version": 1,
  "meta": { "repo":"", "branch":"", "scope":"watermark|pr|weekly|since", "from_sha":"", "to_sha":"HEAD", "generated_at":"", "lang":"en|tr",
            "truncated":false, "bytes":0, "anchor_unresolved":false, "diff_truncated":false, "stats":{"files":0,"insertions":0,"deletions":0} },
  "hitl_events": [ { "id":"h1", "ts":"", "age_hours":0, "needs_priming":false, "type":"hitl_decision|plan_approved",
                     "question":"", "options":[], "chosen":"", "related_files":[] } ],
  "silent_candidates": [ { "id":"s1", "file":"", "lines":"12-30", "category":"security|data|resilience|dependency|business",
                           "score":0, "signals":["timeout","catch"], "hunk":"temizlenmiş+kırpılmış diff", "risk_note":"" } ],
  "excluded_summary": [ { "reason":"lockfile|generated|minified|binary|whitespace_only|env_file", "count":0, "paths":["..."] } ]
}
```
Kurallar: `silent_candidates` `score`'a göre azalan sıralanır (kategori önceliği güvenlik > veri > dayanıklılık > bağımlılık > iş mantığı, sonra sinyal sayısı). Bütçe aşılırsa en düşük skorlu hunk'lar önce atılır ve `meta.truncated=true` yapılır; `stats` ve `excluded_summary` asla kırpılmaz. `needs_priming = age_hours > 24`.

### 8.3 Check-in sonucu (`export --input` girdisi)
Ajan bunu check-in'den sonra yazar; reporter `collect` çıktısını doğrudan asla okumaz.
```json
{
  "schema_version": 1,
  "meta": { "repo":"", "branch":"", "from_sha":"", "to_sha":"", "date":"", "lang":"en|tr" },
  "decisions": [ { "id":"h1", "title":"", "verdict":"understood|clarified", "rationale":"" } ],
  "silent_reviews": [ { "id":"s1", "title":"", "file":"", "line":0, "category":"", "risk":"high|medium|low",
                        "verdict":"approve|revise|explain", "note":"" } ],
  "coverage": { "before":0, "after":0 },
  "blockers": [ { "id":"s1", "summary":"", "file":"", "line":0 } ],
  "excluded": [ { "reason":"", "count":0, "paths":[] } ]
}
```
`coverage`, gösterilen maddelerin kullanıcının artık açıklayabildiği/sahiplendiği yüzdesidir; ajan bunu skill metnindeki kurala göre hesaplar.

## 9. Brief'teki gibi kalan davranışlar

Kapsam çözümleme kuralları (§5A), `git diff -w` ile net diff ve gürültü dışlama, risk skoru sırası, token sınırı, persona ve 4 turluk akış (§5B), A4 2 sayfalık rapor ile Chrome/Chromium/Edge tespiti ve HTML yedeği (§5C), test listesi (§6, Cursor/Antigravity hariç).

## 10. Benim verdiğim kararlar (katılmıyorsan söyle)

- Claude Code hook payload alanları (`session_id`, `transcript_path`, `tool_name`, `tool_input`) build sırasında güncel dokümana karşı doğrulanır; alan eksikse adaptör fail-open çalışır.
- `config.json`'da varsayılan takip modu `opt-in` (public bir araç için daha güvenli); `staffcheck init` bir repoyu etkinleştirir.
- `main` dalı tespiti: önce `origin/HEAD`, sonra `main`, sonra `master`.
- Olay dosyaları aylık döner; okuyucu yalnızca kapsama denk gelen ayları tarar.
- Test hook'ları geçici bir `HOME`/`USERPROFILE`'a yazar (`STAFFCHECK_HOME` ile geçersiz kılınır), böylece testler gerçek `~/.claude`'a dokunmaz.
- Sürüm `0.1.0` ile başlar; README yalnızca İngilizce, Türkçe yalnızca CLI/rapor metinlerinde.
- Proje `C:\Users\kadir\source\repos\staffcheck` altında yaşar, build başında `git init` yapılır.

## 11. Yapıcıya bırakılanlar

Sinyal tespiti ve gürültü desenleri için tam regex'ler, hunk kırpma algoritması, HTML/CSS stili, README ifadeleri.
