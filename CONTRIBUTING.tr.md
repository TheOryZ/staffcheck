# staffcheck'e Katkıda Bulunmak

[English](CONTRIBUTING.md) · **Türkçe**

Yardımınız için teşekkürler! Temel kurallar (aracı güvenilir tutarlar):

- **Yalnızca Node 20+ yerleşik modülleri.** Çalışma zamanı bağımlılığı yok, shell betiği yok, `bash`/`jq` yok.
- **Yakalama hata durumunda açık (fail-open) ve hızlıdır.** `log` yolundaki hiçbir şey hata fırlatmamalı, çıktı yazmamalı, ağı ya da bir LLM'i çağırmamalıdır.
- Telemetride **sır ve dosya içeriği yok.** Veriyi `src/core/sanitize.mjs` üzerinden geçirin.
- **Kullanıcıya görünen her metin `t()` üzerinden geçer** ve her dilde bulunur.
- **Önce test.** `node --test` yeşil kalmalı; geçici repolar ve `STAFFCHECK_HOME` kullanın (bkz. `test/helpers.mjs`), gerçek home dizininizi asla kullanmayın.

## Ajan adaptörü eklemek

Adaptör, `src/adapters/` altında varsayılan bir nesne dışa aktaran tek bir dosyadır:

```js
export default {
  name: "my-agent",
  detect() {},                                  // -> boolean: bu ajan kurulu mu?
  normalizeEvent(event, payload, cwd) {},       // yerel kanca payload'ı -> NormalizedEvent | null
  install({ lang, cwd }) {},                    // tekrarlanabilir -> { changed, files }
  uninstall({ cwd }) {},                        // yalnızca install'ın eklediğini kaldırır -> { changed }
  inspect({ cwd }) {},                          // isteğe bağlı: `staffcheck doctor` için sağlık bilgisi
};
```

1. Yerel olayları kanonik türlere eşleyin: `session_start`, `hitl_decision`, `plan_approved`, `file_touch`, `compact_snapshot`, `session_end`, `commit`. Her birinin `data` alanı için mevcut adaptörlere (`src/adapters/claude-code.mjs`) ve `src/core/telemetry.mjs` dosyasına bakın.
2. Dosya içeriğini asla kaydetmeyin; dosya dokunuşlarında yalnızca yolu tutun (`.env*` dosyalarını `isEnvPath` ile düşürün).
3. Dal ve sha'yı `src/core/git.mjs` içindeki `fastHead(cwd)` ile okuyun (süreç başlatmadan).
4. Ayar birleştirme, yedek alma, bozuk JSON koruması ve `doctor` teşhislerinin tutarlı kalması için `src/adapters/_shared.mjs` (`readJsonObject`, `writeJsonWithBackup`, `relPath`, `writeSkillFile`, `removeSkillDir`, `inspectHookCommands`) ve `src/adapters/bin.mjs` (`hookCommand`) yardımcılarını kullanın. `buildStaffPrompt(lang, { format: "skill" | "rule" })` size yerelleştirilmiş Staff Engineer talimatlarını verir.
5. Adaptörü `src/adapters/index.mjs` içine kaydedin ve testleri `test/adapters.test.mjs` yanına ekleyin (normalleştirme, güvenli birleştirme, tekrarlanabilirlik, temiz kaldırma).

Örnek alınabilecek adaptörler: `claude-code`, `cursor` (kullanıcı seviyesinde kancalar; repo, isteğe bağlı `cwdOf`, `sessionId` ve `resolveRepoDir` kancalarıyla payload'dan bulunur). `antigravity`, araç olayları olan ajanlar için iyi bir örnektir (`hooks.json` içinde adlandırılmış tek bir tanım sahiplenir).

## Dil eklemek

1. `src/i18n/en.mjs` dosyasını `src/i18n/<kod>.mjs` olarak kopyalayın ve değerleri çevirin (`{yer_tutucular}` değişmeden kalmalı).
2. `src/i18n/index.mjs` içine kaydedin (`dicts` ve `availableLangs`).
3. Herhangi bir anahtar eksikse veya yer tutucular farklıysa `test/i18n.test.mjs` başarısız olur.

## Pull request'ler

Testli, küçük ve odaklı PR'lar. Kullanıcıya görünen davranış değişikliğini açıklayın. Lütfen önce kendi işletim sisteminizde `node --test` çalıştırın; macOS/Linux raporları çok değerlidir.
