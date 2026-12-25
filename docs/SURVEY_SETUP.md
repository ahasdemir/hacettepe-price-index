# Hacettepe Öğrenci Harcama Anketi (`/anket`) Kurulum Rehberi

Bu rehber, `/anket` sayfasından gelen anonim öğrenci harcama yanıtlarının Vercel Serverless Function (`api/survey.ts`) üzerinden doğrudan GitHub açık veri reposuna kaydedilmesi ve ağırlıkların otomatik olarak hesaplanması için gerekli kurulum adımlarını özetler.

## Mimari Özeti

```text
/anket (SurveyPage.tsx) & ana sayfa anket çağrıları
  ├─► GET /api/survey (Hacettepe AS24922 IP kontrolü → { eligible: boolean })
  └─► POST /api/survey (Vercel Serverless Function — api/survey.ts, IP doğrulamalı)
        └─► GitHub Contents API (PUT data/survey/responses/YYYY-MM/<uuid>.json)
              └─► GitHub Actions (.github/workflows/survey-weights.yml)
                    └─► node scripts/aggregate_survey_weights.mjs
                          └─► data/survey/weights.json (n >= 50 → status: "active")
                                └─► VERCEL_DEPLOY_HOOK_URL (otomatik yeniden derleme)
```

- **Kampüs Ağı (Hacettepe IP) Kısıtı:** Anket sayfası (`/anket`), menü/ana sayfa anket bağlantıları ve `POST /api/survey` ucu yalnızca Hacettepe Üniversitesi (AS24922 / RIPE NCC) IP aralıklarından (`193.140.216.0/21`, `193.140.224.0/20`, `194.27.160.0/21`, `2001:a98:70::/48`) gelen ziyaretçilere açılır. Kampüs dışındaki kullanıcılar anket butonlarını görmez ve `/anket` bağlantısında 404 alır.
- **Sıfır Kişisel Veri:** IP adresi yalnızca bellek içinde kampüs ağı doğrulaması için anlık kontrol edilir; hiçbir şekilde saklanmaz, günlüklenmez veya istemciye geri döndürülmez. API yalnızca 9 COICOP harcama grubunun normalize edilmiş % paylarını, toplam aylık TL tutarını, UTC saat yuvarlamalı gönderim zamanını (`YYYY-MM-DDTHH:00:00Z`) ve isteğe bağlı anonim demografik etiketleri kaydeder.
- **Eşik Kuralı:** Geçerli yanıt sayısı `50`’ye ulaşana kadar `data/survey/weights.json` içinde `status: "collecting"` ve `weights: null` tutulur; site Kırklareli 2021–22 (Cengiz & Saruç, 2023) proxy ağırlıklarını kullanmaya devam eder.

---

## 1. GitHub Fine-Grained PAT (`GITHUB_SURVEY_TOKEN`) Oluşturma

1. GitHub’da **Settings → Developer settings → Personal access tokens → Fine-grained tokens** sayfasına gidin ve **Generate new token** seçin.
2. Token bilgilerini doldurun:
   - **Token name:** `hacettepe-price-index-survey-writer`
   - **Expiration:** İhtiyacınıza göre belirleyin (ör. 180 veya 365 gün — süresi dolmadan yenileyin).
   - **Repository access:** **Only select repositories** → yalnızca `ahasdemir/hacettepe-price-index` reposunu seçin.
3. **Repository permissions** altında **yalnızca** şu izni verin:
   - **Contents:** `Read and write` *(Metadata: Read-only otomatik eklenir; başka hiçbir izin vermeyin!)*
4. **Generate token** ile üretilen `github_pat_...` anahtarını bir kez kopyalayın.

---

## 2. Vercel Environment Variables Ayarı

1. Vercel Dashboard’da `hacettepe-price-index` projesini açın.
2. **Settings → Environment Variables** sekmesine gidin ve aşağıdaki değişkenleri ekleyin:

| Değişken | Zorunlu | Varsayılan | Açıklama |
|---|---|---|---|
| `GITHUB_SURVEY_TOKEN` | **Evet** | — | Adım 1’de oluşturulan fine-grained PAT (`Production` ve isteğe bağlı `Preview` için işaretleyin). |
| `GITHUB_REPO` | Hayır | `ahasdemir/hacettepe-price-index` | Yanıtların commit edileceği `owner/repo` hedefi. |
| `GITHUB_BRANCH` | Hayır | `main` | Yanıtların commit edileceği dal adı. |
| `SURVEY_EXTRA_ALLOWED_CIDRS` | Hayır | — | Hacettepe AS24922 bloklarına ek olarak izin verilecek virgülle ayrılmış CIDR/IP listesi. |
| `SURVEY_ALLOW_ALL_IPS` | Hayır | `false` | Yalnızca yerel/preview testi için `true` yapıldığında IP kısıtını devre dışı bırakır (canlıda kapalı bırakın). |

3. Değişkenleri kaydettikten sonra Vercel’de **Deployments → Redeploy** ile projeyi yeniden yayınlayın.

> **Not:** `GITHUB_SURVEY_TOKEN` tanımlı değilken `POST /api/survey` güvenli biçimde `503 STORAGE_NOT_CONFIGURED` döndürür; `/anket` arayüzü kullanıcıya anonim JSON çıktısını tek tıkla kopyalama ve GitHub üzerinden paylaşma seçeneği sunar.

---

## 3. Otomatik Ağırlık Hesaplama & Yeniden Derleme (İsteğe Bağlı)

- `data/survey/responses/**` altına her yeni yanıt düştüğünde `.github/workflows/survey-weights.yml` otomatik tetiklenir, `scripts/aggregate_survey_weights.mjs` betiğini çalıştırır ve güncellenen `data/survey/weights.json` dosyasını commit eder.
- `response_count >= 50` (`status: "active"`) olduğunda sitenin otomatik yeniden derlenmesi için Vercel’de **Settings → Git → Deploy Hooks** üzerinden bir `main` deploy hook URL’si oluşturup GitHub repo **Settings → Secrets and variables → Actions** altına `VERCEL_DEPLOY_HOOK_URL` olarak ekleyebilirsiniz (mevcut `update-prices.yml` iş akışında zaten tanımlıysa ek işlem gerekmez).

---

## 4. Yerel Doğrulama

```bash
# 1) Mevcut yanıtlarla ağırlık birleştirmeyi çalıştır
node scripts/aggregate_survey_weights.mjs

# 2) TypeScript derleme kontrolü ve testler
npx tsc --noEmit
npm test
```
