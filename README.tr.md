# staffcheck

[English](README.md) · **Türkçe**

> Yapay zekâ ajanlarıyla kod yazanlar için sakin, 3 dakikalık bir **Staff Engineer check-in'i**.

Yapay zekâ ajanları kodu hızlı teslim eder, ama neyin neden karara bağlandığına dair zihinsel modeli yavaş yavaş kaybedersiniz: onayladığınız kararlar *ve* ajanın tek başına verdiği **sessiz mikro kararlar** (bellek içi önbellek, sabit kodlanmış zaman aşımı, yutulmuş bir exception, güvenlik varsayılanı). Bu boşluğa **kavrayış borcu** (*comprehension debt*) diyoruz.

`staffcheck`, açık kaynaklı ve sıfır bağımlılıklı bir Node.js CLI aracıdır:

1. Siz çalışırken karar telemetrisini **yakalar**: LLM çağrısı yok, ağ yok, repo içinde hiçbir şey yok.
2. İstendiğinde neyin değiştiğini ve neyin riskli olduğunu içeren, token bütçeli bir JSON **toplar**.
3. **Herhangi bir ajanın** sizinle kısa ve samimi bir check-in yapmasını sağlar (en fazla 4 tur, asla sınav havasında değil) ve sonunda bir **PR özeti**, bir **Mikro-ADR** ve isteğe bağlı 2 sayfalık bir **Mühendislik Sahiplik Özeti** (HTML / PDF) üretir.

- Yalnızca Node.js 20+ yerleşik modülleri. Çalışma zamanı bağımlılığı yok. `bash` yok, `jq` yok.
- Hata durumunda açık (fail-open): kancalar ajanınızı veya git'i asla engellemez, çökertmez.
- Gizli: durum `~/.staffcheck/` altında tutulur; sırlar, `.env` dosyaları ve dosya içerikleri asla saklanmaz.
- İngilizce ve Türkçe (`--lang en|tr`).

## Durum

| Ajan / mod | Durum |
|---|---|
| Claude Code (kancalar + skill) | ✅ 0.1 |
| Git üzerinden herhangi bir ajan (`collect --pr`, `--weekly`, isteğe bağlı post-commit kancası) | ✅ 0.1 |
| Cursor (kancalar + skill) | 🧪 deneysel: dokümandan yazıldı, gerçek Cursor'da henüz çalıştırılmadı. Soru olayı yok, bu yüzden check-in yalnızca kod değişikliklerine dayanır. `staffcheck install --agent cursor` ile kurulur; düz `install` onu yalnızca `~/.cursor` varsa ekler. Cursor, Claude Code kancalarını da içe aktarabildiği için ikisini birden kurmak bir düzenlemeyi iki kez kaydedebilir |
| Antigravity CLI (kancalar + skill) | 🧪 deneysel: Windows'ta gerçek bir `agy` 1.5.32 çalıştırmasıyla doğrulandı (oturum, dosya düzenlemeleri ve `ask_question` kaydedilir). Oturum sonu olayı yok. `staffcheck install --agent antigravity` ile kurulur; düz `install` onu yalnızca `~/.gemini` varsa ekler. Kurduktan sonra `agy`'yi yeniden başlatın |
| Windows 10/11 | ✅ elle ve CI'da test edildi |
| macOS, Linux | ✅ CI'da test edildi (macOS, Ubuntu; Node 20 ve 22); henüz elle denenmedi |

## Hızlı başlangıç

```bash
git clone https://github.com/TheOryZ/staffcheck.git
cd staffcheck
npm link                      # ya da: node bin/staffcheck.mjs <komut>

cd projeniz
staffcheck install            # Claude Code kancaları + skill, ayrıca BU repoya git post-commit kancası
                              # (repo core.hooksPath ayarlıyorsa, örn. husky, atlanır)
staffcheck init               # takip, repo başına isteğe bağlıdır (opt-in)
```

Ajanınızla her zamanki gibi çalışın. Check-in istediğinizde ajana şunu söyleyin: **"staffcheck skill'ini çalıştır"** (Claude Code) ya da doğrudan şunu çalıştırın:

```bash
staffcheck collect            # son check-in'inizden beri
staffcheck collect --pr       # bu daldaki her şey, main'e göre
staffcheck collect --weekly   # son 7 gün
staffcheck collect --since 2026-01-01   # ya da 7d, ya da bir commit sha'sı
staffcheck collect --repo ../baska-proje    # üst klasörden bir depo seçin
```

**Tek klasörden birden çok proje:** ajanınızı bir üst klasörde (örn. `source/repos`) başlatabilirsiniz. Düzenlemeler, düzenlenen dosyayı içeren depoya yazılır; yanıtladığınız sorular oturum bazında saklanır ve o oturumun dokunduğu her depoda görünür. Takip yine isteğe bağlıdır. En basit kurulum tek komuttur: `staffcheck init --root ~/source/repos`, o klasörün altındaki her depoyu, istenen derinlikte ve sonradan klonladıklarınız dahil izler (`node_modules` ve nokta ile başlayan klasörler atlanır). Bir depoda `staffcheck disable` yalnızca onu dışarıda bırakır; `staffcheck disable --root <klasör>` klasörü kaldırır. `staffcheck status`, tam olarak neyin neden izlendiğini gösterir. Alternatifler: `init --recursive` (tek seferlik, tek seviye) veya tek depoda `init`; üst klasörde `staffcheck install --recursive` ise altındaki tüm depolara git kancasını ekler.

Ajan bu JSON'u okur ve sizinle konuşarak üzerinden geçer. Sonunda `staffcheck mark-done` çalıştırır ve dışa aktarabilir:

```bash
staffcheck export --format md   --input checkin.json          # PR'a hazır özet
staffcheck export --format adr  --input checkin.json          # docs/adr/NNNN-<slug>.md
staffcheck export --format pdf  --input checkin.json --lang tr
```

PDF dışa aktarma, kurulu bir Chrome, Chromium veya Edge'i başsız (headless) modda kullanır. Hiçbiri bulunamazsa bağımsız `.html` dosyasını ve onu herhangi bir tarayıcıdan yazdırmanız için bir ipucu alırsınız.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `install [--agent claude-code\|git\|all] [--recursive] [--lang en\|tr]` | Tekrarlanabilir (idempotent); diğer kancalarınıza dokunmadan `~/.claude/settings.json` içine birleştirir |
| `uninstall [--agent …] [--purge-data]` | Kancaları ve skill'i kaldırır; `--purge-data` yoksa `~/.staffcheck/` kalır |
| `init [--root [dizin]] [--recursive]` / `disable [--root [dizin]]` | Geçerli repo için ya da bir klasörün altındaki tüm repolar için (`--root`) takibi açar/kapatır |
| `help [komut]` | Tüm komutları birer satırlık açıklamayla listeler; `help <komut>` (ya da `<komut> --help`) o komutun seçeneklerini gösterir |
| `status` | Modu, izlenen klasörleri, dışarıda bırakılan repoları ve geçerli klasörün izlenip izlenmediğini gösterir |
| `log --adapter <ad> --event <olay>` | Kancalar tarafından kullanılır. Yerel payload'ı stdin'den okur; her zaman 0 ile çıkar |
| `collect [--pr\|--branch\|--weekly\|--since X] [--repo yol] [--lang]` | Check-in JSON'unu yazdırır (≤ ~28 KB) |
| `mark-done [--sha]` | Bu dalın filigranını (watermark) ilerletir |
| `export --format md\|html\|pdf\|adr --input dosya.json [--out] [--lang]` | Özeti, ADR'yi veya brief'i yazar |

Veri dizinini taşımak için `STAFFCHECK_HOME` ayarlayın. Yapılandırma `~/.staffcheck/config.json` içindedir (`mode`: `opt-in` veya `all`).

## Risk triyajı nasıl çalışır (LLM yok)

`collect`, **net** değişikliği karşılaştırır (`git diff -w`; geri alınan denemeler asla gündeme gelmez), gürültüyü eler (lockfile'lar, snapshot'lar, minify edilmiş ve ikili dosyalar, yalnızca boşluk değişiklikleri; şeffaflık için hepsi `excluded_summary` altında listelenir) ve her hunk'ı öncelik sırasına göre puanlar: **güvenlik/kimlik doğrulama** > **veri/kalıcılık** > **hata yönetimi/dayanıklılık** > **bağımlılıklar/altyapı** > **iş mantığı**. Çıktı ~28 KB'ı aşacaksa en düşük puanlı hunk'lar önce kırpılır ve `meta.truncated` işaretlenir.

## Kısaca check-in

- **Karar doğrulama (1-2 tur):** onayladığınız bir karar hakkında çoktan seçmeli bir soru; *"başka bir gerekçe / hatırlamıyorum"* seçeneği sakin, 2 cümlelik bir açıklama getirir.
- **Sessiz mikro kararlar (1-2 tur):** ajanın ne eklediği, üretim riski iki madde halinde, ardından `[Onayla]`, `[Revize et]` veya `[Açıkla]`. Karar vermediğiniz şeyler hakkında asla sorgulanmazsınız.
- 24 saatten eski kararlar (`needs_priming`) için önce tek cümlelik bir hatırlatma yapılır.

## Veri sözleşmeleri

JSON şekilleri (`NormalizedEvent`, `collect` çıktısı, check-in sonucu) kaynak kodda tanımlıdır: `src/core/telemetry.mjs`, `src/core/collector.mjs` ve `src/core/reporter.mjs` (`validateCheckin`). `collect` çıktısı `schema_version: 1` taşır.

## Gizlilik

Telemetri yalnızca temizlenmiş yolları, olay türlerini, dal/sha bilgisini ve kısa, maskelenmiş metinleri (≤ 200 karakter) saklar. `.env*` dosyalarına dokunuşlar düşürülür, token/anahtar/parolalar maskelenir, dosya içerikleri asla yazılmaz. Makinenizden hiçbir şey dışarı çıkmaz.

## Geliştirme

```bash
node --test          # tüm testler, kurulacak bağımlılık yok
```

Bir ajan adaptörü veya dil eklemek için [CONTRIBUTING.tr.md](CONTRIBUTING.tr.md) dosyasına bakın.

## Lisans

MIT
