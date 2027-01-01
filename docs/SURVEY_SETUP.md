# Hacettepe Öğrenci Harcama Anketi (`/anket`) Kurulum Rehberi

Bu rehber, `/anket` sayfasından gelen anonim öğrenci harcama yanıtlarının Vercel Serverless Function (`api/survey.ts`) üzerinden doğrudan GitHub açık veri reposuna kaydedilmesi ve ağırlıkların otomatik olarak hesaplanması için gerekli kurulum adımlarını ve güvenlik ayarlarını özetler.

## Mimari Özeti

```text
/anket (SurveyPage.tsx) & ana sayfa anket çağrıları
  ├─► GET /api/survey (sıkı CORS/Origin + Hacettepe AS24922 IP kontrolü → { eligible: boolean })
  └─► POST /api/survey (Vercel Serverless Function — api/survey.ts)
        • Origin / Sec-Fetch-Site / Content-Type: application/json doğrulaması
        • 16 KiB UTF-8 bayt sınırı + anlık stream kesme (413)
        • x-vercel-forwarded-for (sağdan IP) + günlük dönen geçici tuzlu HMAC-SHA256 hız sınırı (429)
        • KVKK veri minimizasyonu: total_try yalnızca bellekte doğrulanır, 1 ondalıklı paylar saklanır
        └─► GitHub Contents API (PUT data/survey/responses/YYYY-MM/<uuid>.json, nötr bot commit kimliği)
              └─► GitHub Actions (.github/workflows/survey-weights.yml)
                    └─► node scripts/aggregate_survey_weights.mjs
                          └─► data/survey/weights.json (n >= 50 ve anomali kilidi yokken status: "active")
                                └─► VERCEL_DEPLOY_HOOK_URL (otomatik yeniden derleme)
```

- **Kampüs Ağı (Hacettepe IP) Kısıtı:** Anket sayfası (`/anket`), menü/ana sayfa anket bağlantıları ve `POST /api/survey` ucu yalnızca Hacettepe Üniversitesi (AS24922 / RIPE NCC) IP aralıklarından (`193.140.216.0/21`, `193.140.224.0/20`, `194.27.160.0/21`, `2001:a98:70::/48`) gelen ziyaretçilere açılır. Üretimde yalnızca Vercel tarafından yazılan `x-vercel-forwarded-for` başlığına güvenilir.
- **KVKK Veri Minimizasyonu:** Ham IP adresi, ad-soyad, e-posta, öğrenci numarası ve aylık toplam harcama (`total_try`) kalıcı kayıtlara yazılmaz. `total_try` ve kalem TL tutarları yalnızca sunucu belleğinde `[500, 250.000]` aralık doğrulaması için kullanılır; kalıcı JSON yalnızca rastgele UUID, UTC saatine yuvarlanmış tarih (`YYYY-MM-DDTHH:00:00Z`), 9 harcama grubunun 1 ondalığa yuvarlanmış % payları (toplam `100.0`) ve isteğe bağlı demografik etiketleri içerir.
- **CORS, CSRF ve Hız Sınırlaması:** Wildcard CORS kapalıdır; varsayılan üretim izin listesi `https://hutufe.hasdemir.me` ve `https://hacettepe-price-index.vercel.app` adresleridir. Çapraz kaynaklı `GET`/`POST` denemeleri `403 FORBIDDEN_ORIGIN`, `application/json` dışı `POST` istekleri `415 UNSUPPORTED_MEDIA_TYPE` ile reddedilir. Günlük dönen geçici tuzlu `HMAC-SHA256` anahtarı ile süreç içi hız sınırlaması uygulanır; dağıtık ortamlar (Upstash Redis / Vercel KV) için `setRateLimitStore` uzantı kancası hazırdır.
- **Eşik ve Anomali Kilidi Kuralı:** Geçerli yanıt sayısı `50`'ye ulaşana kadar (veya `aggregate_survey_weights.mjs` saatlik gönderim patlaması / aşırı tek-grup baskınlığı / kopya profil kümesi tespit edip `anomaly_report.held_for_review: true` kilidi koyduğunda) `data/survey/weights.json` içinde `status: "collecting"` ve `weights: null` tutulur; site Kırklareli 2021–22 (Cengiz & Saruç, 2023) proxy ağırlıklarını kullanmaya devam eder.

## Bilinen Sınırlamalar ve Operasyonel Kısıtlar

- **Kampüs IP kısıtı kaynaklı seçim yanlılığı:** AS24922 kısıtı kampüs dışında yaşayan, mobil veri kullanan veya kurumsal VPN kurmayan öğrencileri dışlar.
- **Örneklem eşiğinin kırılganlığı:** `n ≥ 50` başlangıç eşiği 9 harcama grubu için istatistiksel olarak kırılgan kalmaktadır (mevcut durum: `8 / 50` yanıt); uzun vadede 300–400 yanıt ve kota/raking kalibrasyonu hedeflenmektedir.
- **Süreç içi hız sınırı:** Varsayılan bellek içi (*in-memory*) hız sınırlaması Vercel çoklu serverless instance ve soğuk başlatmalarda paylaşılmaz; üretimde yoğun trafik bekleniyorsa `setRateLimitStore` üzerinden dağıtık depo (Upstash Redis / Vercel KV) bağlanmalıdır.
- **GitHub Contents API yazma ölçeklenebilirliği:** Her yanıtın doğrudan ayrı bir commit olarak yazılması eşzamanlı yüksek katılımda çakışma ve API hız limiti riski oluşturur; büyük ölçekli anket kampanyaları için ölçeklenebilir değildir.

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
| `GITHUB_COMMIT_AUTHOR_NAME` | Hayır | `github-actions[bot]` | GitHub Contents API commit yazar/committer adı. |
| `GITHUB_COMMIT_AUTHOR_EMAIL` | Hayır | `41898282+github-actions[bot]@users.noreply.github.com` | GitHub Contents API commit yazar/committer e-postası. |
| `SURVEY_ALLOWED_ORIGINS` | Hayır | `https://hutufe.hasdemir.me`, `https://hacettepe-price-index.vercel.app` | Varsayılan üretim listesine eklenecek virgülle ayrılmış ek `Origin` listesi. |
| `SURVEY_RATE_LIMIT_MAX` | Hayır | `5` | Pencere başına maksimum `POST /api/survey` isteği. |
| `SURVEY_RATE_LIMIT_WINDOW_MS` | Hayır | `900000` (15 dk) | Hız sınırlama penceresi süresi (milisaniye). |
| `SURVEY_RATE_LIMIT_SALT` | Hayır | *(geçici boot tuzu)* | Günlük dönen `HMAC-SHA256` hız sınırı özetine karıştırılan ek gizli tuz. |
| `SURVEY_EXTRA_ALLOWED_CIDRS` | Hayır | — | Hacettepe AS24922 bloklarına ek olarak izin verilecek virgülle ayrılmış CIDR/IP listesi. |
| `SURVEY_ALLOW_ALL_IPS` | Hayır | `false` | Yalnızca yerel/preview testi için `true` yapıldığında IP kısıtını devre dışı bırakır (canlıda kapalı bırakın). |
| `SURVEY_DEV_MODE` | Hayır | `false` | Yalnızca yerel geliştirme için `true` yapıldığında `localhost` origin ve proxy IP geri dönüşüne izin verir (canlıda kapalı bırakın). |

3. Değişkenleri kaydettikten sonra Vercel’de **Deployments → Redeploy** ile projeyi yeniden yayınlayın.

> **Not:** `GITHUB_SURVEY_TOKEN` tanımlı değilken `POST /api/survey` güvenli biçimde `503 STORAGE_NOT_CONFIGURED` döndürür; `/anket` arayüzü kullanıcıyı GitHub Issue üzerinden kişisel hesapla paylaşıma yönlendirmez, yalnızca geçici hata mesajı ve tekrar deneme seçeneği sunar.

---

## 3. Otomatik Ağırlık Hesaplama & Yeniden Derleme (İsteğe Bağlı)

- `data/survey/responses/**` altına her yeni yanıt düştüğünde `.github/workflows/survey-weights.yml` otomatik tetiklenir, `scripts/aggregate_survey_weights.mjs` betiğini çalıştırır, veri/tip/test/build kapısından geçirir ve güncellenen `data/survey/weights.json` dosyasını commit eder.
- `response_count >= 50` (`status: "active"`) olduğunda sitenin otomatik yeniden derlenmesi için Vercel’de **Settings → Git → Deploy Hooks** üzerinden bir `main` deploy hook URL’si oluşturup GitHub repo **Settings → Secrets and variables → Actions** altına `VERCEL_DEPLOY_HOOK_URL` olarak ekleyebilirsiniz (mevcut `update-prices.yml` iş akışında zaten tanımlıysa ek işlem gerekmez).

---

## 4. Yerel Doğrulama

```bash
# 1) Mevcut yanıtlarla ağırlık birleştirmeyi ve veri doğrulamasını çalıştır
npm run aggregate-survey
npm run validate-data

# 2) Tüm TypeScript hedeflerini ve test/kapsam kapısını doğrula
npm run typecheck
npm run test:coverage
```
