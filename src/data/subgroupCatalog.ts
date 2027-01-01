import webtufeJson from '../../data/webtufe_and_weights.json';
import type { ExpenditureSubgroup, GroupId, SubgroupSeriesPoint } from '../types';
import { formatPeriodShort } from '../utils/format';
import {
  getLatestWebTufeApparelSubgroupsMonthly,
  isWebTufeMonthlySubgroup,
  parseWebTufeDataset,
  type WebTufeMonthlySubgroup,
} from './schemas';

export type { WebTufeMonthlySubgroup };

export interface SubgroupSpec {
  id: string;
  groupId: GroupId;
  code: string;
  name: string;
  shortName: string;
  description: string;
  dataOrigin: ExpenditureSubgroup['dataOrigin'];
  /** Underlying raw series IDs aggregated into this subgroup (kept internal; never shown as raw prices in UI) */
  itemIds: string[];
}

/**
 * COICOP-2018 / Web TÜFE-style subgroup taxonomy under the 9 main expenditure groups.
 * Every indexed raw series in `itemRegistry.ts` maps to exactly one subgroup so
 * intra-group subgroup weights sum to exact 100.00% and Laspeyres group indices match identically.
 */
export const SUBGROUP_SPECS: SubgroupSpec[] = [
  // =========================================================================
  // 01 · GIDA VE ALKOLSÜZ İÇECEKLER
  // =========================================================================
  {
    id: 'gida_taze_genel',
    groupId: 'gida',
    code: '01.1',
    name: 'Taze Gıda ve Tamamlayıcı Gıda Sepeti (ŞOK Hariç Web TÜFE)',
    shortName: 'Taze & Tamamlayıcı Gıda (ŞOK Hariç)',
    description:
      'Doğrudan ŞOK sepetinde izlenen 5 alt grup (yağ, çay, yumurta, süt, tahıl) çift sayımı önlemek için ağırlıklı olarak arındırılmış Web TÜFE tamamlayıcı gıda zinciri (et, ekmek, peynir, taze sebze-meyve).',
    dataOrigin: 'webtufe',
    itemIds: [
      'webtufe_gida_genel',
      'sok_pilic_bonfile_kg',
      'sok_domates_kg',
      'sok_patates_kg',
      'sok_su_5l',
    ],
  },
  {
    id: 'gida_tahil_makarna',
    groupId: 'gida',
    code: '01.2',
    name: 'Makarna, Bulgur ve Tahıl Ürünleri',
    shortName: 'Makarna & Tahıllar',
    description:
      'Kampüs market sepetindeki temel makarna, pilavlık bulgur ve kuru bakliyat serileri.',
    dataOrigin: 'hacettepe',
    itemIds: [
      'sok_piyale_makarna_500g',
      'sok_anadolu_pilavlik_bulgur_1kg',
      'sok_anadolu_osmancik_pirinc_1kg',
      'sok_anadolu_kirmizi_mercimek_1kg',
      'sok_uno_tost_ekmegi_550g',
    ],
  },
  {
    id: 'gida_sut_yumurta',
    groupId: 'gida',
    code: '01.3',
    name: 'Süt, Süt Ürünleri ve Yumurta',
    shortName: 'Süt & Yumurta',
    description:
      'Kampüs market sepetindeki tam yağlı süt ve koli yumurta serilerinin ağırlıklı endeksi.',
    dataOrigin: 'hacettepe',
    itemIds: [
      'sok_mis_bakraclik_sut_1l',
      'sok_yumurta_30_m',
      'sok_yumurta_15_l',
      'sok_mis_uht_yarim_yagli_sut_1l',
      'sok_mis_uht_tam_yagli_sut_1l',
      'sok_mis_beyaz_peynir_500g',
      'sok_mis_yogurt_1500g',
    ],
  },
  {
    id: 'gida_yaglar',
    groupId: 'gida',
    code: '01.4',
    name: 'Bitkisel Sıvı Yağlar',
    shortName: 'Bitkisel Sıvı Yağlar',
    description:
      'Kampüs market sepetindeki 1 L ve 5 L ayçiçek yağı serilerinden oluşturulan alt grup endeksi.',
    dataOrigin: 'hacettepe',
    itemIds: ['sok_evin_aycicek_1l', 'sok_evin_aycicek_5l'],
  },
  {
    id: 'gida_cay_icecek',
    groupId: 'gida',
    code: '01.5',
    name: 'Çay ve Sıcak İçecekler',
    shortName: 'Çay & İçecekler',
    description:
      'Kampüs market sepetindeki siyah çay serilerinden derlenen sıcak içecek alt grubu.',
    dataOrigin: 'hacettepe',
    itemIds: ['sok_deren_harman_cay_1kg', 'sok_deren_rize_cay_1kg'],
  },

  // =========================================================================
  // 02 · ULAŞTIRMA
  // =========================================================================
  {
    id: 'ulastirma_ego',
    groupId: 'ulastirma',
    code: '02.1',
    name: 'Şehir İçi Toplu Taşıma (EGO Otobüs & Metro)',
    shortName: 'EGO Otobüs & Metro',
    description:
      'ABB EGO aylık sınırsız öğrenci abonmanı ile öğrenci ve tam tek biniş raylı/otobüs tarifeleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['ego_ogrenci_abonman', 'ego_ogrenci_tek_binis', 'ego_tam_tek_binis'],
  },
  {
    id: 'ulastirma_dolmus',
    groupId: 'ulastirma',
    code: '02.2',
    name: 'Ankara Minibüs ve Dolmuş Hatları',
    shortName: 'Minibüs & Dolmuş',
    description:
      'Ankara Minibüsçüler Odası öğrenci ve kısa mesafe indi-bindi hat tarifeleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['dolmus_ogrenci', 'dolmus_kisa_mesafe', 'dolmus_uzun_mesafe'],
  },
  {
    id: 'ulastirma_sehirlerarasi',
    groupId: 'ulastirma',
    code: '02.3',
    name: 'Şehirlerarası Yolcu Taşımacılığı (YHT & Otobüs)',
    shortName: 'Şehirlerarası (YHT & Otobüs)',
    description:
      'Ankara–İstanbul hattında TCDD Yüksek Hızlı Tren ve AŞTİ şehirlerarası otobüs bilet tarifeleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['tcdd_yht_ankara_istanbul', 'asti_ankara_istanbul_otobus'],
  },
  {
    id: 'ulastirma_kampus_otopark',
    groupId: 'ulastirma',
    code: '02.4',
    name: 'Kampüs Araç Giriş ve Otopark Hizmetleri',
    shortName: 'Kampüs Otopark & Pul',
    description:
      'Hacettepe öğrenci taşıt tanıtım pulu (sticker) ve Sıhhiye öğrenci otopark abonelikleri.',
    dataOrigin: 'hacettepe',
    itemIds: ['hu_tasit_tanitim_pulu_ogrenci', 'hu_sihhiye_otopark_ogrenci'],
  },

  // =========================================================================
  // 03 · KONUT VE BARINMA
  // =========================================================================
  {
    id: 'barinma_hu_yurt',
    groupId: 'barinma',
    code: '03.1',
    name: 'Üniversite Yurtları, Öğrenci Evleri ve Konukevleri',
    shortName: 'Üniversite Yurtları & Öğr. Evleri',
    description:
      'Hacettepe SKSDB Beytepe/Sıhhiye yurtları, öğrenci evleri ve konukevi aylık barınma tarifeleri.',
    dataOrigin: 'hacettepe',
    itemIds: [
      'hu_yurt_4k_standart',
      'hu_beytepe_oe_2k_14m2',
      'hu_beytepe_oe_2k_19m2',
      'hu_beytepe_oe_1k_studyo',
      'hu_sihhiye_oe_2k',
      'hu_konukevi1_tek_standart',
    ],
  },
  {
    id: 'barinma_kira',
    groupId: 'barinma',
    code: '03.2',
    name: 'Ankara Kiralık Konut İlan Piyasası (Yeni Sözleşme)',
    shortName: 'Kiralık Konut İlanı (Ankara)',
    description:
      'BETAM Sahibindex Ankara kiralık konut ilan (asking-rent) birim metrekare göstergesi; mevcut kiracı yenileme oranından ziyade yeni sözleşme piyasa fiyatını yansıtır.',
    dataOrigin: 'ankara_resmi',
    itemIds: [
      'betam_ankara_kira_m2',
      'endeksa_cankaya_kira_m2',
      'endeksa_etimesgut_kira_m2',
    ],
  },
  {
    id: 'barinma_enerji_su',
    groupId: 'barinma',
    code: '03.3',
    name: 'Elektrik, Doğalgaz ve Su Faturaları',
    shortName: 'Elektrik, Doğalgaz & Su',
    description:
      'EPDK mesken elektrik, Başkentgaz Ankara doğalgaz ve ASKİ mesken su-atıksu kademe tarifeleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: [
      'epdk_elektrik_mesken_dusuk',
      'baskentgaz_ankara_dogalgaz_m3',
      'aski_ankara_su_mesken_k1',
    ],
  },
  {
    id: 'barinma_kyk',
    groupId: 'barinma',
    code: '03.4',
    name: 'Devlet (KYK) Öğrenci Yurtları',
    shortName: 'KYK Öğrenci Yurtları',
    description:
      'GSB / KYGM kampüs ve genel tip KYK öğrenci yurtlarının aylık resmi ücret tarifeleri.',
    dataOrigin: 'mixed',
    itemIds: ['kyk_tip_6', 'kyk_tip_1', 'kyk_tip_4'],
  },
  {
    id: 'barinma_ozel_yurt',
    groupId: 'barinma',
    code: '03.5',
    name: 'Özel Kampüs Öğrenci Yurtları',
    shortName: 'Özel Kampüs Yurtları',
    description:
      'Beytepe kampüs içi özel yurt (Atatepe) taksitli aylık barınma tarifesi (topluluk teyitli arşiv).',
    dataOrigin: 'hacettepe',
    itemIds: [
      'atatepe_2k_yillik',
      'atatepe_1k_aylik',
      'atatepe_3k_aylik',
      'parlar_2k_aylik',
      'parlar_1k_aylik',
    ],
  },

  // =========================================================================
  // 04 · YEMEKHANE, LOKANTA VE KAFE
  // =========================================================================
  {
    id: 'yemekhane_merkez',
    groupId: 'yemekhane_kafe',
    code: '04.1',
    name: 'Kampüs Yemekhane Hizmetleri',
    shortName: 'Kampüs Yemekhane',
    description:
      'Hacettepe Merkez Yemekhane rezervasyonlu öğün, rezervasyonsuz öğün ve öğrenci kahvaltı tarifeleri.',
    dataOrigin: 'hacettepe',
    itemIds: [
      'hu_yemekhane_ogun_ogrenci',
      'hu_yemekhane_ogun_rezervasyonsuz',
      'hu_yemekhane_kahvalti_ogrenci',
    ],
  },
  {
    id: 'yemekhane_kafe_zincir',
    groupId: 'yemekhane_kafe',
    code: '04.2',
    name: 'Kampüs Kafe ve Yeme-İçme İşletmeleri',
    shortName: 'Kampüs Kafe & İşletmeler',
    description:
      'Beytepe kampüs içi kafe zincirleri ve yemek işletmelerinin ağırlıklı fiyat değişim endeksi.',
    dataOrigin: 'hacettepe',
    itemIds: [
      'coffeelab_filtre_kahve',
      'coffy_filtre_kahve',
      'parlar_cati_acik_bufe_yemek',
      'atatepe_ev_yemegi_kg',
      'atatepe_pilav_ustu_tavuk',
      'atatepe_kasarli_tost',
      'atatepe_costa_filtre_kahve',
    ],
  },
  {
    id: 'yemekhane_kantin',
    groupId: 'yemekhane_kafe',
    code: '04.3',
    name: 'Fakülte Kantinleri ve Hızlı Atıştırmalık',
    shortName: 'Fakülte Kantinleri',
    description:
      'Fakülte kantinlerindeki sıcak içecek ve hızlı atıştırmalık ürünlerinden oluşan alt grup.',
    dataOrigin: 'hacettepe',
    itemIds: ['kantin_cay', 'kantin_tost'],
  },

  // =========================================================================
  // 05 · GİYİM VE AYAKKABI (fallback spec if Web TÜFE monthly breakdown absent)
  // =========================================================================
  {
    id: 'giyim_genel',
    groupId: 'giyim',
    code: '05.1',
    name: 'Giyim ve Ayakkabı Genel (Web TÜFE)',
    shortName: 'Giyim & Ayakkabı Genel',
    description: 'Web TÜFE Giyim ve Ayakkabı aylık fiyat endeksi.',
    dataOrigin: 'webtufe',
    itemIds: ['webtufe_giyim_ayakkabi'],
  },

  // =========================================================================
  // 06 · SPOR, DİNLENCE VE KÜLTÜR
  // =========================================================================
  {
    id: 'spor_atletik_havuz',
    groupId: 'spor_kultur',
    code: '06.1',
    name: 'Kampüs Yüzme Havuzu Üyelikleri',
    shortName: 'Yüzme Havuzu Üyelikleri',
    description:
      'Hacettepe Atletik yıllık, 3 aylık ve günübirlik öğrenci havuz giriş tarifeleri.',
    dataOrigin: 'hacettepe',
    itemIds: [
      'hu_atletik_havuz_12ay',
      'hu_atletik_havuz_3ay',
      'hu_atletik_havuz_gunluk',
      'hu_atletik_havuz_6ay',
    ],
  },
  {
    id: 'spor_atletik_fitness',
    groupId: 'spor_kultur',
    code: '06.2',
    name: 'Kampüs Fitness ve Kombine Üyelikler',
    shortName: 'Fitness & Kombine Spor',
    description:
      'Hacettepe Atletik yıllık fitness ve havuz+fitness kombine öğrenci üyelik tarifeleri.',
    dataOrigin: 'hacettepe',
    itemIds: [
      'hu_atletik_fitness_12ay',
      'hu_atletik_kombine_2026',
      'hu_atletik_fitness_3ay',
      'hu_atletik_fitness_6ay',
    ],
  },
  {
    id: 'kultur_tiyatro',
    groupId: 'spor_kultur',
    code: '06.3',
    name: 'Tiyatro, Sahne Sanatları ve Müze',
    shortName: 'Tiyatro, Sahne & Müze',
    description:
      'Devlet Tiyatroları Ankara öğrenci bilet tarifesi ve DÖSİMM MüzeKart İndirimli yıllık öğrenci ücreti.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['dt_ankara_ogrenci_bilet', 'muzekart_indirimli_ogrenci'],
  },
  {
    id: 'kultur_sinema',
    groupId: 'spor_kultur',
    code: '06.4',
    name: 'Sinema ve Festival Gösterimleri',
    shortName: 'Sinema & Festival',
    description: 'Ankara öğrenci sinema ve film festivali bilet tarifeleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['sinema_ankara_aff_ogrenci'],
  },

  // =========================================================================
  // 07 · BİLGİ VE İLETİŞİM
  // =========================================================================
  {
    id: 'iletisim_mobil',
    groupId: 'bilgi_iletisim',
    code: '07.1',
    name: 'Mobil İletişim ve Öğrenci GSM Paketleri',
    shortName: 'Mobil GSM Paketleri',
    description:
      'Üç büyük operatörün taahhütlü gençlik/öğrenci mobil paketleri ve BTK telsiz kullanım ücreti.',
    dataOrigin: 'ankara_resmi',
    itemIds: [
      'turkcell_gnc_20gb',
      'vodafone_freezone_genclik',
      'tt_selfy_genclik',
      'btk_telsiz_kullanim',
    ],
  },
  {
    id: 'iletisim_internet',
    groupId: 'bilgi_iletisim',
    code: '07.2',
    name: 'Sabit Ev ve Yurt İnternet Hizmetleri',
    shortName: 'Sabit İnternet',
    description: 'Ev/yurt sabit genişbant internet aylık abonelik tarifesi.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['turknet_ozgur_iletisim'],
  },
  {
    id: 'iletisim_dijital',
    groupId: 'bilgi_iletisim',
    code: '07.3',
    name: 'Dijital Müzik ve Video Abonelikleri',
    shortName: 'Dijital Abonelikler',
    description: 'Öğrenci indirimli dijital müzik ve video platform abonelikleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['spotify_premium_ogrenci', 'youtube_premium_ogrenci'],
  },
  {
    id: 'iletisim_genel_webtufe',
    groupId: 'bilgi_iletisim',
    code: '07.4',
    name: 'Diğer İletişim ve Ekipman (Web TÜFE)',
    shortName: 'Diğer İletişim (Web TÜFE)',
    description:
      'Telefon, bilgisayar ve tamamlayıcı iletişim hizmetlerini kapsayan Web TÜFE iletişim serisi.',
    dataOrigin: 'webtufe',
    itemIds: ['webtufe_bilgi_iletisim'],
  },

  // =========================================================================
  // 08 · ALKOLLÜ İÇECEKLER VE TÜTÜN
  // =========================================================================
  {
    id: 'alkol_sigara',
    groupId: 'alkol_tutun',
    code: '08.1',
    name: 'Tütün Ürünleri ve Sigaralar',
    shortName: 'Tütün & Sigara',
    description: 'Resmi ÖTV güncellemeleriyle izlenen orta segment tütün ürünleri endeksi.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['sigara_orta_segment'],
  },
  {
    id: 'alkol_bira',
    groupId: 'alkol_tutun',
    code: '08.2',
    name: 'Biralar',
    shortName: 'Biralar',
    description: 'Standart 50 cl malt içecek resmi tavsiye satış listesi değişim endeksi.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['bira_50cl_efes_tuborg'],
  },
  {
    id: 'alkol_distile',
    groupId: 'alkol_tutun',
    code: '08.3',
    name: 'Yüksek Alkollü İçkiler',
    shortName: 'Yüksek Alkollü İçkiler',
    description: 'Resmi ÖTV listeleriyle izlenen distile içki alt grup endeksi.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['raki_70cl_yeni_raki'],
  },
  {
    id: 'alkol_genel_webtufe',
    groupId: 'alkol_tutun',
    code: '08.4',
    name: 'Diğer Alkollü İçkiler ve Şarap (Web TÜFE)',
    shortName: 'Diğer Alkol & Şarap (Web TÜFE)',
    description: 'Tamamlayıcı Web TÜFE Alkollü İçecekler ve Tütün aylık endeks zinciri.',
    dataOrigin: 'webtufe',
    itemIds: ['webtufe_alkol_tutun'],
  },

  // =========================================================================
  // 09 · EĞİTİM VE KAMPÜS HİZMETLERİ
  // =========================================================================
  {
    id: 'egitim_osym_lisansustu',
    groupId: 'egitim_kampus',
    code: '09.1',
    name: 'Lisansüstü ve Akademik Dil Sınavları (ALES, YDS & YÖKDİL)',
    shortName: 'ALES, YDS & YÖKDİL',
    description: 'ÖSYM ALES, YDS ve YÖKDİL akademik başvuru ücret tarifelerinden oluşan alt grup.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['osym_ales', 'osym_yds', 'osym_yokdil'],
  },
  {
    id: 'egitim_osym_genel',
    groupId: 'egitim_kampus',
    code: '09.2',
    name: 'Merkezi Kamu ve Uzmanlık Sınavları (KPSS & TUS)',
    shortName: 'KPSS & TUS Sınavları',
    description:
      'Aktif üniversite öğrencilerini kapsayan ÖSYM KPSS Lisans ve TUS başvuru ücret tarifeleri (YKS lise mezunları için olduğundan sepet dışıdır).',
    dataOrigin: 'ankara_resmi',
    itemIds: [
      'osym_kpss_lisans_gygk',
      'osym_tus',
      'osym_yks_oturum',
      'osym_kpss_lisans_alan',
      'osym_kpss_onlisans',
    ],
  },
  {
    id: 'egitim_katki_payi',
    groupId: 'egitim_kampus',
    code: '09.3',
    name: 'Üniversite Katkı Payı ve Öğrenim Ücretleri',
    shortName: 'Katkı Payı & Öğrenim',
    description: 'Resmî Gazete ile belirlenen yıllık yükseköğretim katkı payı tavan tarifesi.',
    dataOrigin: 'hacettepe',
    itemIds: ['hu_katki_payi_muhendislik_uzatmali'],
  },
  {
    id: 'egitim_tezsiz_yl',
    groupId: 'egitim_kampus',
    code: '09.4',
    name: 'Tezsiz Yüksek Lisans Programları',
    shortName: 'Tezsiz Yüksek Lisans',
    description: 'Hacettepe SBE tezsiz yüksek lisans programlarının kredi başı resmi ücretleri.',
    dataOrigin: 'hacettepe',
    itemIds: ['hu_tezsiz_yl_sbe', 'hu_tezsiz_yl_mba'],
  },
  {
    id: 'egitim_kirtasiye',
    groupId: 'egitim_kampus',
    code: '09.5',
    name: 'Kırtasiye ve Ders Malzemeleri',
    shortName: 'Kırtasiye Malzemeleri',
    description:
      'Fotokopi kağıdı, defter ve kalem ürünlerinden oluşan kırtasiye alt grubu (2027 zinciri).',
    dataOrigin: 'ankara_resmi',
    itemIds: [
      'ofisgross_a4_fotokopi_500lu',
      'ofisgross_spiralli_defter_a4',
      'ofisgross_tukenmez_kalem',
    ],
  },
  {
    id: 'egitim_yabanci_dil',
    groupId: 'egitim_kampus',
    code: '09.6',
    name: 'Uluslararası Yabancı Dil Sınavları (TOEFL & IELTS)',
    shortName: 'TOEFL & IELTS',
    description:
      'Yurt dışı lisansüstü, değişim ve kariyer başvurularında kullanılan ETS TOEFL iBT (TCMB USD kuru) ve IDP/British Council IELTS Academic sınav ücretleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: ['toefl_ibt_ets', 'ielts_academic_tr'],
  },
  {
    id: 'egitim_mesleki_lisans',
    groupId: 'egitim_kampus',
    code: '09.7',
    name: 'Mesleki Lisanslama ve Sektör Sertifikaları (CFA, SPL, SEGEM, İSG, IT)',
    shortName: 'Mesleki Lisans & Sertifika',
    description:
      'İktisat/işletme (CFA Level I, SPL e-LS), aktüerya/sigortacılık (SEGEM TPYS & Aktüerlik) ve mühendislik/güvenlik/bulut (İSG, CompTIA Security+, AWS) mesleki sınav ücretleri.',
    dataOrigin: 'ankara_resmi',
    itemIds: [
      'cfa_level1_early',
      'spl_els_modul_ogrenci',
      'segem_tpys',
      'isg_uzmanlik_sinavi',
      'comptia_security_plus',
      'aws_cloud_practitioner',
      'spl_els_modul_standart',
      'segem_aktuerlik_seviye2',
    ],
  },
];

function getDefaultApparelSubgroups(): WebTufeMonthlySubgroup[] {
  return getLatestWebTufeApparelSubgroupsMonthly(parseWebTufeDataset(webtufeJson));
}

const APPAREL_DESCRIPTIONS: Record<string, string> = {
  'Kadın ve kız çocuk giysileri':
    'Web TÜFE COICOP-2018 kadın ve kız çocuk dış/iç giyim alt grup aylık endeksi.',
  'Erkek ve erkek çocuk giysileri':
    'Web TÜFE COICOP-2018 erkek ve erkek çocuk giyim alt grup aylık endeksi.',
  'Erkek ayakkabıları':
    'Web TÜFE COICOP-2018 erkek spor ve günlük ayakkabı alt grup aylık endeksi.',
  'Kadın ayakkabıları':
    'Web TÜFE COICOP-2018 kadın spor ve günlük ayakkabı alt grup aylık endeksi.',
  'Diğer giyim eşyaları':
    'Web TÜFE COICOP-2018 aksesuar ve diğer giyim eşyaları alt grup aylık endeksi.',
};

function slugifyTr(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Largest-remainder (Hamilton) normalization so rounded 2-decimal weights sum to exact 100.00.
 */
export function normalizeSubgroupWeightsTo100(rawWeights: number[]): number[] {
  const total = rawWeights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return rawWeights.map(() => 0);

  const scaled = rawWeights.map((w, idx) => {
    const exactBasisPts = (w / total) * 10000;
    const floored = Math.floor(exactBasisPts);
    return { idx, floored, remainder: exactBasisPts - floored };
  });

  let remaining = 10000 - scaled.reduce((sum, s) => sum + s.floored, 0);
  const byRemainder = [...scaled].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remaining; i++) {
    byRemainder[i].floored += 1;
  }

  const result = new Array<number>(rawWeights.length);
  for (const entry of scaled) {
    result[entry.idx] = Number((entry.floored / 100).toFixed(2));
  }
  return result;
}

/**
 * Builds the 5 official Web TÜFE COICOP apparel subgroups for group 05 (`giyim`).
 * Returns an empty array if monthly apparel subgroup data is unavailable.
 */
export function buildWebTufeApparelSubgroups(
  groupWeight: number,
  groupYoYContrib: number | null,
  sourceSubgroups?: WebTufeMonthlySubgroup[]
): ExpenditureSubgroup[] {
  const resolvedSource = sourceSubgroups ?? getDefaultApparelSubgroups();
  const valid = resolvedSource.filter(
    (s): s is WebTufeMonthlySubgroup => isWebTufeMonthlySubgroup(s) && s.monthly.length >= 2
  );
  if (valid.length === 0) return [];

  const normalizedIntra = normalizeSubgroupWeightsTo100(valid.map((s) => s.weight));
  const rawContribSum = valid.reduce((sum, s) => sum + (s.yoy_contrib ?? 0), 0);

  return valid.map((sub, idx) => {
    const monthly = [...sub.monthly].sort((a, b) => a.period.localeCompare(b.period));
    const basePeriod = monthly[0].period;
    let level = 100;
    const levelByPeriod = new Map<string, number>();
    const series: SubgroupSeriesPoint[] = monthly.map((row, rowIdx) => {
      if (rowIdx > 0) {
        level *= 1 + row.mom / 100;
      }
      levelByPeriod.set(row.period, level);

      let yoy: number | null = null;
      if (rowIdx === monthly.length - 1) {
        yoy = Number(sub.yoy.toFixed(2));
      } else {
        const year = Number.parseInt(row.period.slice(0, 4), 10);
        const prevYearPeriod = `${year - 1}-${row.period.slice(5, 7)}`;
        const prevYearLevel = levelByPeriod.get(prevYearPeriod);
        if (typeof prevYearLevel === 'number' && prevYearLevel > 0) {
          yoy = Number((((level / prevYearLevel) - 1) * 100).toFixed(2));
        }
      }

      return {
        period: row.period,
        label: formatPeriodShort(row.period),
        index: Number(level.toFixed(2)),
        mom: rowIdx === 0 ? null : Number(row.mom.toFixed(2)),
        yoy,
      };
    });

    const latestIndex = series[series.length - 1]?.index ?? 100;
    const intraGroupWeight = normalizedIntra[idx];
    const headlineWeight = Number(((groupWeight * intraGroupWeight) / 100).toFixed(2));

    // Proportionally allocate groupYoYContrib across Web TÜFE apparel subgroups when available
    const headlineYoYContrib =
      groupYoYContrib !== null && Math.abs(rawContribSum) > 0.0001
        ? Number((((sub.yoy_contrib ?? 0) / rawContribSum) * groupYoYContrib).toFixed(2))
        : null;

    return {
      id: `giyim_${slugifyTr(sub.name)}`,
      groupId: 'giyim',
      code: `05.${idx + 1}`,
      name: sub.name,
      shortName: sub.name,
      description:
        APPAREL_DESCRIPTIONS[sub.name] ??
        `Web TÜFE COICOP-2018 ${sub.name} alt grup aylık fiyat endeksi.`,
      dataOrigin: 'webtufe',
      intraGroupWeight,
      headlineWeight,
      basePeriod,
      series,
      latestIndex,
      // Apparel sub-series start after 2025-01 (e.g. 2025-12 = 100) rather than 2025-01 = 100;
      // do not report a shorter-window cumulative change alongside 2025-01=100 series.
      cumulativeChange:
        basePeriod === '2025-01' ? Number((latestIndex - 100).toFixed(2)) : null,
      latestMoM: Number(sub.mom.toFixed(2)),
      latestYoY: Number(sub.yoy.toFixed(2)),
      headlineYoYContrib,
      underlyingSeriesCount: 1,
    };
  });
}
