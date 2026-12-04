# VI RUSH — Kanal ve yayın operasyon kılavuzu

Bu belge, otomatik fabrikanın teknik kapılarını ve YouTube kanalındaki 53 mevcut videonun incelenme sırasını açıklar. Hiçbir izlenme, keşfet veya viral sonuç garanti edilmez.

## 1. Yayın öncesi zorunlu eleme

The channel owner has approved automatic public publishing. The account `Yugi2x` / broadcaster ID `936171791`, associated with the 28 November 2026 removal incident, is permanently excluded from the automatic publishing candidate pool. Generic and spoiler/leak/film/TV/cutscene source-title signals are rejected. This is a risk-reduction policy, not a guarantee that Content ID or a future rights-holder takedown cannot occur; streamer clips can contain third-party material that is not identifiable from Twitch metadata.

**Current operating state (30 November 2026):** unattended public publishing is configured on, but the Worker dispatches only candidates that have a recorded creator reuse permission, a valid GTA VI footage-rights basis, and separate audio/music rights evidence. The current live database has zero creators satisfying that complete rule, so the automatic queue is empty; no fake approval or blanket bypass is applied. A Twitch download URL is not proof that every frame/audio segment belongs to the streamer. Generic source titles such as `w`, `fight` and `shootout` are rejected because they cannot support a truthful, differentiated SEO package.

Her Twitch kaynağı aşağıdaki sırayla kontrol edilir:

1. Twitch klibinin gerçekten GTA VI kategorisinde olduğu doğrulanır.
2. Yayıncı Partner değilse, takipçi toplamı 100.000 veya altındaysa ve canlı izleyici toplamı 750 veya altındaysa aday olarak tutulur.
3. Son 7 günlük, en fazla 15.000 görüntülenmeli kliplerden yayıncı başına en fazla 2 adet seçilir.
4. Kaynak klibin süresi, oyun kategorisi ve yayıncı kimliği tekrar doğrulanır.
5. Son 9:16 kadrajda kalıcı yayıncı face-cam, ağır bulanıklık ve teknik bozukluk taranır.
6. Görüntü karelerinden içerik parmak izi çıkarılır. Önceden yayımlanmış aynı görüntüyle yeterince benzer ve aynı sırada eşleşirse aday reddedilir.
7. Başlık, açıklama, altyazı, watermark ve kapak hazırlanır.
8. Otomatik kontrolleri geçen klip 9:16 MP4'e dönüştürülür ve YouTube'a public gönderilir.

Yayıncıdan alınan izin, Rockstar/Take-Two'nun oyun görüntüsü haklarını veya videodaki üçüncü taraf müziğin lisansını otomatik olarak vermez. Twitch'in indirme/paylaşma özelliği de tek başına YouTube ve ticari kullanım için bir lisans sayılmaz.

Rockstar'ın kamuya açık fan politikası genel olarak yalnızca non-commercial kullanımı kapsar. Videodan para kazanılan veya içeriğin bir ürün/hizmet tanıtımında kullanıldığı bir kanal için bu genel politika yeterli kabul edilmemelidir; yazılı yayıncı/lisans izni gerekir. Otomasyon, klip için ayrı yayıncı formu veya manuel onay istemez; kamuya açık kliplerin yeniden yayınlanması yine de üçüncü taraf hak iddiası/takedown riski taşıyabilir. Resmî politika: https://support.rockstargames.com/articles/7bNaeoMFTV0iUDGhStTXvz/policy-on-posting-copyrighted-rockstar-games-material

## 2. Görüntü ve kapak standardı

- İlk kare bulanık olmamalıdır.
- 9:16 orta kadrajın ilk 8 saniyesi içinden en net kare kapak olarak seçilir.
- Başlık metni kısa, okunaklı ve yüksek kontrastlı olmalıdır.
- İlk olay kancası ekranda en fazla 1,1 saniye kalır; uzun logo veya boş açılış kullanılmaz.
- Kaynak konuşması otomatik olarak İngilizce altyazıya çevrilir; yayıncı sesinin kendisi korunur. Güvenilir konuşma bulunamazsa altyazı eklenmez.
- Bu filtreler yerel OpenCV sezgisel kontrolleridir; yüzleri veya bulanıklığı yüzde 100 doğrulukla sınıflandıran bir yapay zekâ garantisi değildir. Belirsiz/şüpheli klipler insan incelemesine alınmalıdır.

Shorts kapağı için YouTube'un güncel yardım sayfası ve API kuralları izlenir. `thumbnails.set` Shorts'u destekler ve `youtube.upload` OAuth kapsamı bu API çağrısı için yeterlidir. `youtube.readonly` varsa yükleyici video işleme durumunu `succeeded` olana kadar API'den takip eder; yalnızca `youtube.upload` varsa 120 saniye bekleyip kapağı yine yükler. API'ye çok erken gönderilen kapak uygulanmayabileceği için bekleme korunur. Özel Shorts kapağı hesabın doğrulanmış/uygun olmasına da bağlıdır:
- https://support.google.com/youtube/answer/72431
- https://developers.google.com/youtube/data-api/reference/rest/v3/thumbnails/set

## 3. Başlık standardı

Hedef uzunluk: 40–60 karakter. Her başlık gerçek klipte görülen olaya dayanmalı; başlıkta görünmeyen bir kaza, polis kovalamacası, gizli detay veya karakter davranışı varmış gibi yazılmamalıdır. Aynı kaynak olayı farklı kelimelerle tekrar tekrar paketlenmemelidir.

20 örnek — bunlar yalnızca ilgili olay gerçekten klipte varsa kullanılmalıdır:

1. GTA 6 Police Chase Turns Into a Close Escape
2. One Wrong Turn Changes This GTA 6 Night Drive
3. A GTA 6 Crash Nobody Saw Coming on Vice City Streets
4. This GTA 6 NPC Reaction Is Perfectly Timed
5. The Hidden Detail in This GTA 6 Street Scene
6. GTA 6: The Fastest Way to Lose the Cops?
7. This GTA 6 Getaway Almost Goes Wrong at Night
8. A Strange GTA 6 Encounter on Vice City Streets
9. How This GTA 6 Chase Ends Is Not What You Expect
10. GTA 6: A Split-Second Decision During a Fight
11. This GTA 6 Traffic Moment Gets Out of Control
12. The Detail That Makes This GTA 6 Scene Stand Out
13. A Risky GTA 6 Escape Through Vice City Streets
14. GTA 6 Nightlife: One Moment Worth a Second Look
15. Did You Catch This GTA 6 Character Detail?
16. This GTA 6 Driving Mistake Was Costly in Vice City
17. A GTA 6 Police Stop Takes a Sudden Turn in Vice City
18. Watch What Happens During This GTA 6 Mission
19. The Most Unexpected Turn in This GTA 6 Clip
20. A GTA 6 Stream Moment With Perfect Timing

## 4. Açıklama ve etiket standardı

Her videoda ilk iki satır klibin gerçek konusunu anlatır. Ardından izleyiciye tek bir doğal soru, VI RUSH'a abone olma çağrısı, gerçek yayıncı kredisi ve 3–5 ilgili hashtag gelir.

Örnek şablon:

```text
[Specific event] in Grand Theft Auto VI (GTA 6).
[One short, accurate sentence describing what actually happens.]

What would you have done in this moment?
Subscribe to VI RUSH for more GTA VI clips and gameplay.

Clip creator: [Verified creator name]
Original source: [Twitch clip URL]

#GTA6 #GTAVI #[ActualTopic] #Shorts
```

Etiket seçimi:
- Temel: GTA 6, GTA VI, Grand Theft Auto VI.
- Olayla ilgili uzun kuyruk: GTA 6 police chase, GTA 6 Vice City car crash, GTA 6 NPC reaction gibi, yalnızca gerçekten uyuyorsa.
- Yayıncı/kanal adı yalnızca doğru ve izin kapsamı uygunsa.
- Hashtag'ler 3–5 adetle sınırlı, videonun gerçek konusuyla ilgili olmalıdır. "Trend" görünmek için alakasız hashtag eklenmez.

Önemli: YouTube, başlık, kapak ve açıklamanın keşif açısından etiketlerden daha önemli olduğunu; etiketlerin genellikle sınırlı rol oynadığını söylüyor. Etiketleri spam gibi doldurmak yerine doğru yazım/alternatif arama terimleri için kullanın:
https://support.google.com/youtube/answer/146402

## 5. İlk 53 videonun güvenli toplu denetim sırası

Hiçbir videoyu otomatik olarak silme, yeniden yükleme veya Content ID uyuşmazlığına itiraz etme. Önce YouTube Studio'da her videonun gerçek durumunu kontrol edin.

1. Content > Restrictions alanında videoları "Copyright" durumuna göre ayırın.
2. Content ID claim, bölgesel/global block, takedown ve copyright strike kayıtlarını ayrı gruplara ayırın.
3. Claim ayrıntısında hak sahibini, eşleşen ses/görüntü bölümünü ve ülke politikasını kaydedin.
4. Kaynak klip, yayıncı kullanım izni, izin verilen saniye ve ses/müzik lisansını eşleştirin.
5. İzin süresi aşılmışsa kaydı riskli olarak işaretleyin; mevcut Short'u kesmeyin, silmeyin veya yeniden yayımlamayın.
6. Content ID müzik eşleşmesi varsa hak sahibini ve eşleşen bölümü not edin; mevcut Short'ta müziği değiştirmeyin veya kaldırmayın.
7. Bulguları yalnızca denetim kaydına ekleyin; başlık, açıklama, etiket veya kapak değiştirmeyin.
8. Studio'daki Restrictions durumunu ve denetim sonucunu kaydedin; 53 videonun tamamı olduğu gibi kalır.
9. Claim'e itiraz etmeyin veya hak talebini kaldırmaya çalışmayın; bu adım için ayrıca açık talimat gerekir.
10. Takedown/strike varsa türünü ve son tarihini kaydedin; mevcut videoda karşı bildirim veya başka işlem başlatmayın.

Content ID claim videoyu engelleyebilir, para kazanmayı hak sahibine yönlendirebilir veya sadece takip edebilir. Copyright strike ise geçerli bir telif kaldırma talebiyle ilgilidir ve farklı sonuçları vardır. 1–3 dakika arasındaki Shorts'ta aktif Content ID claim varsa video engellenebilir:
- https://support.google.com/youtube/answer/6013276
- https://support.google.com/youtube/answer/2814000
- https://support.google.com/youtube/answer/15424877

## 6. Otomatik yayın öncesi kalite kontrol listesi

- [ ] GTA VI kategorisi Twitch verisiyle doğrulandı.
- [ ] Yayıncı Partner değil; takipçi sayısı doğrulanmış ve 100.000 veya altında.
- [ ] Canlı izleyici sayısı 750 veya altında; klip son 7 günde oluşturulmuş.
- [ ] Klip süresi 25–80 saniyelik odaklı kesite uygun.
- [ ] Kalıcı yayıncı face-cam veya istenmeyen insan kamera katmanı bulunmuyor.
- [ ] Oyun görüntüsü net; ağır blur veya decode sorunu yok.
- [ ] Görsel parmak izi geçmiş yayınlarla karşılaştırıldı; aynı klip daha önce yayımlanmamış.
- [ ] İlk kare/kapak keskin ve başlık içerikle birebir uyumlu.
- [ ] Başlık, açıklama, kredi ve hashtag'ler videoya özgü; yayın sonrası hak/claim sonucu izleniyor.

## 7. YouTube Studio'da bakılacak 5 performans ölçütü

**Analytics automation state:** the current refresh token has `youtube.upload` but is missing `yt-analytics.readonly`. The automated daily analytics schedule is intentionally disabled to avoid recurring false-success or failed-email runs. After the one-time Google OAuth reauthorization, replace the GitHub `YOUTUBE_REFRESH_TOKEN` secret and run **VI RUSH YouTube Analytics** manually; only then re-enable the daily schedule. The publishing token continues to work independently.

1. **Shown in feed:** Short'un Shorts akışında kaç kez gösterildiği. Gösterim var ama izlenme azsa ilk kare, konu veya açılış zayıf olabilir.
2. **How many chose to view / Stayed to watch:** İzleyenlerle kaydırıp geçenlerin oranı. Düşükse ilk 1–2 saniyenin konusunu ve ilk kareyi değiştirin.
3. **Engaged views:** İlk saniyeleri geçip izlemeye devam eden izleyiciler. Bu sayı yükselmiyorsa kanca/olay geç başlıyor olabilir.
4. **Average view duration ve Average percentage viewed:** İzleyicinin ne kadar kaldığı. Düşüşün olduğu noktada gereksiz intro, tekrar, sessizlik veya bağlam kaybı olabilir.
5. **Subscribers gained, likes ve comments:** Hangi konu/formatın gerçek izleyiciye ve aboneye dönüştüğünü gösterir.

YouTube Studio > Analytics > Content > Shorts ve her Short'un Engagement raporunu kullanın. "Shown in feed", "How many chose to view", "Engaged views", "Average view duration" ve "Average percentage viewed" resmî Shorts ölçütleridir:
https://support.google.com/youtube/answer/12942217
https://support.google.com/youtube/answer/12220281

## 8. Büyüme ve yayın temposu

- İlk 1,1 saniyede olayın ne olduğunu gösterin; uzun logo, boş kart veya yapay "wait for it" kullanmayın.
- Tek bir sabit şablonu klipten klibe kopyalamayın. İçerik ve editoryal katkı gerçekten değişmeli.
- Sırf 60 saniyeyi doldurmak için görüntü uzatmayın. İzin verilen kaynak süresi ve klibin kendi hikâyesi süreyi belirlesin.
- Yükleme saati ve sıklığını varsayım ile değil, Audience raporundaki izleyicilerin YouTube'da aktif olduğu zamanlarla test edin.
- Telifli yayıncı müziğini otomatik olarak "güvenli" saymayın; kaynak sesinin hakları ayrı kontrol edilir.
- İzlenme düşüşünü yalnızca başlığa bağlamayın; izleyici seçimi, izlenme süresi ve izleyici memnuniyetini birlikte okuyun.

## 9. Bilinen entegrasyon sınırı

Mevcut YouTube OAuth refresh token testi `youtube.upload` iznini doğruladı. Bu yetki hem yeni video yüklemeye hem de `thumbnails.set` çağrısına yeterlidir. Ek `youtube.readonly`/`youtube.force-ssl` kapsamları yalnızca işleme durumunu API'den kesin olarak okumak için kullanılır; bunlar yoksa yeni videonun kapağı için 120 saniyelik bekleme yoluna geçilir. `youtube.force-ssl` ile mevcut video metadata düzenleme ve `yt-analytics.readonly` ile Analytics API raporları ayrı/opsiyonel işlemlerdir; mevcut 53 video bu otomasyon tarafından değiştirilmez.

Eski videolardaki gerçek claim/strike ayrıntıları YouTube Studio'dan alınmalıdır. Yeni render filtresi önceki telif iddialarını ortadan kaldırmaz.
