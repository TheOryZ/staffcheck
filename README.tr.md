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
| Antigravity CLI (kancalar + skill) | ✅ 0.1: oturum, dosya düzenlemeleri (`write_file`/`edit_file`) ve `ask_question` cevapları kaydedilir (her soru için ayrı karar). Oturum sonu olayı yok. `staffcheck install --agent antigravity` ile kurulur; düz `install` onu yalnızca `~/.gemini` varsa ekler. Kurduktan sonra `agy`'yi yeniden başlatın |
| Windows 10/11 | ✅ elle ve CI'da test edildi |
| macOS, Linux | ✅ CI'da test edildi (macOS, Ubuntu; Node 20 ve 22); henüz elle denenmedi |

## Hızlı başlangıç

```bash
npm install -g staffcheck

# makine başına bir kez, kullandığınız her ajan için (Türkçe check-in için --lang tr ekleyin):
staffcheck install --agent claude-code     # kancalar + /staffcheck skill'i
staffcheck install --agent antigravity     # Antigravity CLI için aynısı

# neyin izleneceğini söyleyin (opt-in): bir klasörün altındaki her depo, her derinlikte ...
staffcheck init --root ~/source/repos
# ... ya da tek bir depo:  cd projeniz && staffcheck init

staffcheck status                          # tam olarak neyin neden izlendiğini gösterir
staffcheck help                            # tüm komutlar, birer satır
```

> `install` komutunu `npx` ile çalıştırmayın — kancalar kalıcı bir yerel binary yoluna ihtiyaç duyar ve `staffcheck install` geçici `npx`/`dlx` önbellek yollarını reddeder. Kaynak koddan kurmak için: `git clone https://github.com/TheOryZ/staffcheck.git && cd staffcheck && npm link`.

Zaten açık olan ajan oturumlarını yeniden başlatın: kancalar oturum başında okunur. Düz `staffcheck install` Claude Code'u, ayrıca geçerli repoya git post-commit kancasını (repo `core.hooksPath` ayarlıyorsa, örn. husky, atlanır) kurar; Cursor ve Antigravity'yi ise yalnızca `~/.cursor` veya `~/.gemini` varsa ekler.

Ajanınızla her zamanki gibi çalışın. Check-in istediğinizde Claude Code ya da Antigravity'de **`/staffcheck`** yazın (ya da ajana "staffcheck skill'ini çalıştır" deyin) veya doğrudan şunu çalıştırın:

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
| `install [--agent claude-code\|antigravity\|cursor\|git\|all] [--recursive] [--lang en\|tr]` | Tekrarlanabilir (idempotent); diğer kancalarınıza dokunmadan ajanın kendi ayarına birleştirir (`~/.claude/settings.json`, `~/.gemini/config/hooks.json`, `~/.cursor/hooks.json`) |
| `uninstall [--agent …] [--purge-data]` | Kancaları ve skill'i kaldırır; `--purge-data` yoksa `~/.staffcheck/` kalır |
| `init [--root [dizin]] [--recursive]` / `disable [--root [dizin]]` | Geçerli repo için ya da bir klasörün altındaki tüm repolar için (`--root`) takibi açar/kapatır |
| `help [komut]` | Tüm komutları birer satırlık açıklamayla listeler; `help <komut>` (ya da `<komut> --help`) o komutun seçeneklerini gösterir |
| `status` | Modu, izlenen klasörleri, dışarıda bırakılan repoları ve geçerli klasörün izlenip izlenmediğini gösterir |
| `doctor [--repo yol]` | Kanca sağlığını, binary yollarını, skill dosyalarını ve son kaydedilen olayları kontrol eder |
| `log --adapter <ad> --event <olay>` | Kancalar tarafından kullanılır. Yerel payload'ı stdin'den okur; her zaman 0 ile çıkar |
| `collect [--pr\|--branch\|--weekly\|--since X] [--repo yol] [--lang]` | Check-in JSON'unu yazdırır (≤ ~28 KB) |
| `mark-done [--sha] [--repo yol]` | Bu dalın filigranını (watermark) ilerletir |
| `export --format md\|html\|pdf\|adr --input dosya.json [--out] [--repo yol] [--lang]` | Özeti, ADR'yi veya brief'i yazar |

Veri dizinini taşımak için `STAFFCHECK_HOME` ayarlayın. Yapılandırma `~/.staffcheck/config.json` içindedir: `lang`, `mode` (`opt-in` veya `all`; `all` makinedeki her depoyu izler ve bilerek komut satırından açılmaz), izlenen `roots` ve `enabled_repos` / `disabled_repos`. `staffcheck status` bunun okunabilir halidir.

## Risk triyajı nasıl çalışır (LLM yok)

`collect`, **net** değişikliği karşılaştırır (`git diff -w`; geri alınan denemeler asla gündeme gelmez), gürültüyü eler (lockfile'lar, snapshot'lar, minify edilmiş ve ikili dosyalar, yalnızca boşluk değişiklikleri; şeffaflık için hepsi `excluded_summary` altında listelenir) ve her hunk'ı öncelik sırasına göre puanlar: **güvenlik/kimlik doğrulama** > **veri/kalıcılık** > **hata yönetimi/dayanıklılık** > **bağımlılıklar/altyapı** > **iş mantığı**. Çıktı ~28 KB'ı aşacaksa en düşük puanlı hunk'lar önce kırpılır ve `meta.truncated` işaretlenir.

## 3 dakikalık bir check-in neye benzer?

PR açmadan hemen önce **`/staffcheck`** yazın (ya da ajanınızdan `staffcheck` skill'ini çalıştırmasını isteyin). Tipik bir 2 turluk check-in şöyle görünür:

```text
Ajan (Tur 1 — Karar doğrulama):
  feat/webhook-order-sync dalında sipariş önbelleği için bellek içi Map seçtiniz.
  Buradaki temel ödünleşim neydi?
  A) Redis'e göre daha düşük gecikme; ancak restart'ta veri kaybı ve kopyalar arası ayrışma
  B) Yatay kopyalar arasında güçlü tutarlılık
  C) Deploy sonrası kalıcı saklama
  D) Farklı bir sebep / hatırlamıyorum

Siz: D

Ajan:
  Sorun değil — bellek içi Map v1 için Redis eklemeden hızlı ve sade bir çözüm sunar,
  ancak her yeniden başlatmada sıfırlanır ve birden fazla kopya arasında paylaşılmaz.

Ajan (Tur 2 — Sessiz mikro karar · src/orders/cache.js:42):
  • Webhook yüklerini saklayan, TTL veya üst sınırı olmayan bir bellek içi Map eklendi.
  • Üretim riski: webhook yeniden deneme dalgalarında bellek sınırsız büyüyüp worker'ı OOM'a düşürebilir.
  [Approve]  [Revise]  [Explain]

Siz: Revise — merge öncesi 1.000 kayıt üst sınırı ekleyelim.
```

Sonunda ajan `staffcheck mark-done` çalıştırır, **PR'a hazır bir özet** ve `dosya:satır` referanslı bir **Düzeltme Listesi** verir; isterseniz sıralı bir **Mikro-ADR** (`docs/adr/0001-feat-webhook-order-sync.md`) ya da 2 sayfalık **Mühendislik Sahiplik Özeti** dışa aktarır:

![Mühendislik Sahiplik Özeti önizlemesi](docs/images/ownership-brief.png)

## Kısaca check-in

- **Karar doğrulama (1-2 tur):** onayladığınız bir karar hakkında çoktan seçmeli bir soru; *"başka bir gerekçe / hatırlamıyorum"* seçeneği sakin, 2 cümlelik bir açıklama getirir.
- **Sessiz mikro kararlar (1-2 tur):** ajanın ne eklediği, üretim riski iki madde halinde, ardından `[Onayla]`, `[Revize et]` veya `[Açıkla]`. Karar vermediğiniz şeyler hakkında asla sorgulanmazsınız.
- 24 saatten eski kararlar (`needs_priming`) için önce tek cümlelik bir hatırlatma yapılır.
- **Deterministik sahiplik kapsamı:** raporlar LLM'in tahmin ettiği yüzdeler yerine karar sonuçlarınızdan türetilen kesin sayımları (`1/4 (%25) → 3/4 (%75)`) gösterir.

## Veri sözleşmeleri

JSON şekilleri (`NormalizedEvent`, `collect` çıktısı, check-in sonucu) kaynak kodda tanımlıdır: `src/core/telemetry.mjs`, `src/core/collector.mjs` ve `src/core/reporter.mjs` (`validateCheckin`). `collect` çıktısı `schema_version: 1` taşır.

## Gizlilik

Telemetri yalnızca temizlenmiş yolları, olay türlerini, dal/sha bilgisini ve kısa, maskelenmiş metinleri (≤ 200 karakter) saklar: bir commit mesajının ilk satırı ile ajanınızla verdiğiniz kararların soruları ve cevapları. `.env*` dosyalarına dokunuşlar düşürülür, token/anahtar/parolalar maskelenir, dosya içerikleri asla yazılmaz. Maskeleme desen tabanlıdır, bu yüzden bir garanti değil, ek bir güvenlik ağı olarak düşünün.

`staffcheck` kendisi ağ üzerinden hiçbir şey göndermez. Akılda tutulması gereken tek nokta: check-in çalıştırdığınızda ajanınız `collect` çıktısını (küçük, maskelenmiş fark parçaları, ≤ ~28 KB) okur; yani bu parçalar, ajanın zaten üzerinde çalıştığı kod gibi, o ajanın model sağlayıcısına gider. Yalnızca rahat olduğunuz klasörleri izleyin ve iş depolarını izlemeden önce işvereninizin politikasına bakın. Güvenlik modeli ve zafiyet bildirimi için [SECURITY.md](SECURITY.md) dosyasına bakın.

## Diğer ajanlarla kullanım (Codex CLI, Windsurf, Cline, OpenCode, Aider)

Özel bir kanca adaptörü olmasa bile `staffcheck` git üzerinden tüm kodlama ajanlarıyla çalışır:

1. `staffcheck init` (ya da `staffcheck init --root ~/source/repos`) ve isteğe bağlı `staffcheck install --agent git` çalıştırın.
2. PR açmadan önce ajanınıza şunu söyleyin:
   > *"`staffcheck collect --pr` çalıştır, en fazla 4 turda en kritik riskleri benimle gözden geçir (tek başına verdiğin sessiz kararlar için beni sınama — riski özetleyip Approve/Revise/Explain sun), sonunda `staffcheck mark-done` çalıştır ve bir PR özeti hazırla."*

Kullandığınız ajan için yerleşik kanca desteği istiyorsanız [Ajan adaptörü talebi](https://github.com/TheOryZ/staffcheck/issues/new?template=agent_adapter.md) açabilir ya da [CONTRIBUTING.tr.md](CONTRIBUTING.tr.md) dosyasına bakabilirsiniz.

## Sorun giderme

- **Hiçbir şey kaydedilmiyor:** depoda `staffcheck doctor` çalıştırın — kanca kurulumunu, binary yollarını, skill dosyalarını ve son olayları kontrol eder. Ajan oturumunun `install`'dan *sonra* açıldığından emin olun (Antigravity: `agy`'yi yeniden başlatın). Node sürümünüzü değiştirdiyseniz (`nvm`/`fnm`/`volta`), kanca yolunu yenilemek için `staffcheck install` komutunu tekrar çalıştırın.
- **PowerShell `npm link` / `staffcheck` komutunu engelliyor:** bir kez `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` çalıştırın.
- **İstemediğiniz bir depo izleniyor:** içinde `staffcheck disable` çalıştırın (`--root` kapsamındaki depolar için de çalışır).
- **Her şeyi durdurmak için:** her ajan için `staffcheck uninstall`, `staffcheck disable --root <klasör>` ve `~/.staffcheck/` klasörünü silin (ya da `uninstall --purge-data`).

## Geliştirme

```bash
node --test          # tüm testler, kurulacak bağımlılık yok
```

Bir ajan adaptörü veya dil eklemek için [CONTRIBUTING.tr.md](CONTRIBUTING.tr.md) dosyasına bakın.

## Lisans

MIT
