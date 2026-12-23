# Piper voices

Generated from [catalog.json](catalog.json) by `tools/scaffold-voices.mjs`;
edit the catalog, not this file. Voices come from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) at revision
`614fc090ceb399b07c52e6c9e4c8cc6523a44b9f`. No voice file ships with BlazorSpeech: the browser downloads a
voice when it is first used and keeps it only if its SHA-256 matches the one
pinned here (see [README.md](README.md#security)).

A voice fine-tuned from another model also carries that model's terms; the
license column names both (attribution is due for CC BY and CC BY-SA). A note
marks what the MODEL_CARD leaves open. Each voice's MODEL_CARD is next to its
model on Hugging Face.

## Voices (77, 4.8 GB if all are used)

| Language | Voice | Gender | Quality | Speakers | Download | License | Key |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Afrikaans (South Africa) | Google Afrikaans |  | medium | 9 | 73 MB | CC BY-SA 4.0 (OpenSLR 32); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `af_ZA-google-medium` |
| Bulgarian (Bulgaria) | Dimitar |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `bg_BG-dimitar-medium` |
| Bangla (Bangladesh) | Google Bangla |  | medium | 16 | 73 MB | CC BY-SA 4.0 (OpenSLR 37) and CMU license (CMU Indic); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `bn_BD-google-medium` |
| Catalan (Spain) | Ona |  | medium | 1 | 60 MB | CC BY-SA 3.0 ES (UPC FestCat); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `ca_ES-upc_ona-medium` |
| Czech (Czechia) | Jirka | male | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `cs_CZ-jirka-medium` |
| Czech (Czechia) | Kasandra | female | medium | 1 | 61 MB | CC BY 4.0 (Cassandra-Kasandra-piper-cz, Ondřej Šimek) (note: MODEL_CARD names no base model) | `cs_CZ-kasandra-medium` |
| German (Germany) | Kerstin | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `de_DE-kerstin-medium` |
| German (Germany) | Thorsten | male | medium | 1 | 60 MB | CC0 (Thorsten-Voice); fine-tuned from rdh (CC0) | `de_DE-thorsten-medium` |
| Greek (Greece) | Rapunzelina | female | medium | 1 | 60 MB | CC0 (Greek single-speaker speech dataset) | `el_GR-rapunzelina-medium` |
| British English | Alba | female | medium | 1 | 60 MB | CC BY 4.0 (University of Edinburgh); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `en_GB-alba-medium` |
| British English | ARU |  | medium | 12 | 73 MB | CC BY 4.0 (University of Liverpool, Acoustics Research Unit); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `en_GB-aru-medium` |
| British English | Cori | female | high | 1 | 109 MB | Public domain (LibriVox) | `en_GB-cori-high` |
| British English | Northern English | male | medium | 1 | 60 MB | CC BY-SA 4.0 (OpenSLR 83); fine-tuned from rdh (CC0) | `en_GB-northern_english_male-medium` |
| British English | VCTK |  | medium | 109 | 73 MB | CC BY 4.0 (CSTR VCTK Corpus 0.92, University of Edinburgh); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `en_GB-vctk-medium` |
| American English | Bryce | male | medium | 1 | 61 MB | Public domain (the speaker's own recordings) | `en_US-bryce-medium` |
| American English | Hi-Fi TTS 92 | female | medium | 1 | 60 MB | CC BY 4.0 (Hi-Fi TTS) | `en_US-hifi_tts_92-medium` |
| American English | Joe |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `en_US-joe-medium` |
| American English | John | male | medium | 1 | 61 MB | Public domain (LibriVox); fine-tuned from kristin (public domain) | `en_US-john-medium` |
| American English | Kathleen | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `en_US-kathleen-medium` |
| American English | Kristin | female | medium | 1 | 61 MB | Public domain (LibriVox) | `en_US-kristin-medium` |
| American English | LJSpeech | female | medium | 1 | 61 MB | Public domain (LJ Speech) | `en_US-ljspeech-medium` |
| American English | Mike |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `en_US-mike-medium` |
| American English | Norman | male | medium | 1 | 61 MB | Public domain (LibriVox) | `en_US-norman-medium` |
| American English | Sam |  | medium | 1 | 60 MB | Apache-2.0 (Sam, non-binary voice, Accenture); fine-tuned from rdh (CC0) | `en_US-sam-medium` |
| European Spanish | DaveFX |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `es_ES-davefx-medium` |
| European Spanish | Sharvard |  | medium | 2 | 73 MB | CC BY 3.0 (Spanish Harvard sentences); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `es_ES-sharvard-medium` |
| Mexican Spanish | Ald |  | medium | 1 | 60 MB | Unlicense; fine-tuned from rdh (CC0) | `es_MX-ald-medium` |
| Mexican Spanish | Claude |  | high | 1 | 60 MB | Apache-2.0 (HirCoir/Piper-TTS-Spanish) (note: MODEL_CARD names no base model) | `es_MX-claude-high` |
| Estonian (Estonia) | News |  | medium | 4 | 73 MB | CC BY (Estonian news sentences corpus); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `et_EE-news-medium` |
| Basque (Spain) | Antton |  | medium | 1 | 60 MB | CC BY 4.0; fine-tuned from rdh (CC0) | `eu_ES-antton-medium` |
| Basque (Spain) | Maider |  | medium | 1 | 60 MB | CC BY 4.0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `eu_ES-maider-medium` |
| Persian (Iran) | Amir | male | medium | 1 | 60 MB | CC0 (datacula.com); fine-tuned from rdh (CC0) | `fa_IR-amir-medium` |
| Finnish (Finland) | Harri |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `fi_FI-harri-medium` |
| French (France) | SIWIS |  | medium | 1 | 60 MB | CC BY 4.0 (SIWIS); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `fr_FR-siwis-medium` |
| French (France) | UPMC |  | medium | 2 | 73 MB | CC BY-SA 4.0 (UPMC Jessica and Pierre, MaryTTS); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `fr_FR-upmc-medium` |
| Gujarati (India) | Google Gujarati |  | medium | 35 | 73 MB | CC BY-SA 4.0 (OpenSLR 78); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `gu_IN-google-medium` |
| Hungarian (Hungary) | Anna | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `hu_HU-anna-medium` |
| Hungarian (Hungary) | Berta | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `hu_HU-berta-medium` |
| Hungarian (Hungary) | Imre | male | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `hu_HU-imre-medium` |
| Armenian (Armenia) | Gor |  | medium | 1 | 61 MB | GPL-2.0 (davit312/piper-TTS-Armenian); fine-tuned from bryce (public domain) | `hy_AM-gor-medium` |
| Italian (Italy) | Paola | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `it_IT-paola-medium` |
| Italian (Italy) | Serena | female | medium | 1 | 61 MB | CC BY 4.0 (serena-synthetic-it-27h) (note: trained on a synthetic dataset) | `it_IT-serena-medium` |
| Kazakh (Kazakhstan) | ISSAI |  | high | 6 | 122 MB | CC BY 4.0 (IS2AI Kazakh TTS) | `kk_KZ-issai-high` |
| Kannada (India) | Google Kannada |  | medium | 45 | 73 MB | CC BY-SA 4.0 (OpenSLR 79); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `kn_IN-google-medium` |
| Latvian (Latvia) | Aivars | male | medium | 1 | 61 MB | CC0 (note: MODEL_CARD names no base model) | `lv_LV-aivars-medium` |
| Malayalam (India) | Google Malayalam |  | medium | 38 | 73 MB | CC BY-SA 4.0 (OpenSLR 63); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `ml_IN-google-medium` |
| Marathi (India) | Google Marathi |  | medium | 9 | 73 MB | CC BY-SA 4.0 (OpenSLR 64); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `mr_IN-google-medium` |
| Nepali (Nepal) | Chitwan |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `ne_NP-chitwan-medium` |
| Nepali (Nepal) | Google Nepali |  | medium | 18 | 73 MB | CC BY-SA 4.0 (OpenSLR 43); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `ne_NP-google-medium` |
| Flemish | Flemish Guy | male | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `nl_BE-flemishguy-medium` |
| Flemish | Nathalie | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `nl_BE-nathalie-medium` |
| Flemish | RDH |  | medium | 1 | 60 MB | CC0 (r-dh/dutch-vl-tts) | `nl_BE-rdh-medium` |
| Dutch (Netherlands) | Alex |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `nl_NL-alex-medium` |
| Dutch (Netherlands) | Pim |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `nl_NL-pim-medium` |
| Dutch (Netherlands) | Ronnie |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `nl_NL-ronnie-medium` |
| Norwegian Bokmål (Norway) | NVCC |  | medium | 10 | 73 MB | CC0; fine-tuned from rdh (CC0) | `no_NO-nvcc-medium` |
| Norwegian Bokmål (Norway) | Talesyntese |  | medium | 1 | 60 MB | CC0 (National Library of Norway, oai-nb-no-sbr-15); fine-tuned from rdh (CC0) | `no_NO-talesyntese-medium` |
| Polish (Poland) | Darkman |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `pl_PL-darkman-medium` |
| Polish (Poland) | Gosia | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `pl_PL-gosia-medium` |
| Polish (Poland) | MC Speech |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `pl_PL-mc_speech-medium` |
| Brazilian Portuguese | Cadu |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `pt_BR-cadu-medium` |
| Brazilian Portuguese | Faber |  | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `pt_BR-faber-medium` |
| Brazilian Portuguese | Jeff |  | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `pt_BR-jeff-medium` |
| European Portuguese | Tugão |  | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `pt_PT-tugão-medium` |
| Romanian (Romania) | Mihai | male | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `ro_RO-mihai-medium` |
| Russian (Russia) | Denis | male | medium | 1 | 60 MB | CC0; fine-tuned from rdh (CC0) | `ru_RU-denis-medium` |
| Russian (Russia) | Dmitri | male | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `ru_RU-dmitri-medium` |
| Sinhala (Sri Lanka) | Google Sinhala |  | medium | 11 | 73 MB | CC BY-SA 4.0 (OpenSLR 30); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `si_LK-google-medium` |
| Slovak (Slovakia) | Lili | female | medium | 1 | 60 MB | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `sk_SK-lili-medium` |
| Slovenian (Slovenia) | Artur | male | medium | 1 | 60 MB | CC BY 4.0 (artur_studio_tts) (note: MODEL_CARD names no base model) | `sl_SI-artur-medium` |
| Albanian (Albania) | Edon | male | medium | 1 | 60 MB | CC0 (edonseki/folsh.ai); fine-tuned from rdh (CC0) | `sq_AL-edon-medium` |
| Swedish (Sweden) | Alma | female | medium | 1 | 60 MB | CC BY 4.0 (NST Swedish TTS, Språkbanken) (note: MODEL_CARD names no base model) | `sv_SE-alma-medium` |
| Swedish (Sweden) | NST |  | medium | 1 | 60 MB | CC0 (National Library of Norway, oai-nb-no-sbr-17) | `sv_SE-nst-medium` |
| Tamil (India) | Google Tamil |  | medium | 40 | 73 MB | CC BY-SA 4.0 (OpenSLR 65); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `ta_IN-google-medium` |
| Telugu (India) | Google Telugu |  | medium | 39 | 73 MB | CC BY-SA 4.0 (OpenSLR 66); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `te_IN-google-medium` |
| Ukrainian (Ukraine) | Lada | female | medium | 1 | 60 MB | Apache-2.0 (OpenTTS Lada); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `uk_UA-lada-medium` |
| Vietnamese (Vietnam) | VAIS-1000 |  | medium | 1 | 60 MB | CC BY 4.0 (VAIS-1000); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `vi_VN-vais1000-medium` |

## Not offered (65)

| Voice | Why |
| --- | --- |
| `ar_JO-clartts-medium` | needs Arabic diacritics (tashkeel) added to the text first, which the engine does not do; license is fine (CC BY 4.0) |
| `ar_JO-kareem-medium` | dataset license not stated ("see URL") |
| `cy_GB-bu_tts-medium` | fine-tuned from lessac |
| `cy_GB-gwryw_gogleddol-medium` | fine-tuned from lessac |
| `da_DK-talesyntese-medium` | fine-tuned from lessac |
| `de_DE-kerstin-low` | fine-tuned from ryan (CC BY-NC-SA 4.0) |
| `de_DE-mls-medium` | 236 unnamed speakers; license is fine (CC BY 4.0) |
| `de_DE-thorsten_emotional-medium` | its speakers are moods of one person, a special case outside standard Piper use; license is fine (CC0) |
| `el_GR-joy-medium` | dataset is CC BY-NC 4.0 |
| `en_GB-alan-medium` | all rights reserved (Mycroft AI), not licensed for commercial use |
| `en_GB-jenny_dioco-medium` | dataset license not stated ("see URL") |
| `en_GB-semaine-medium` | dataset is CC BY-NC-SA 4.0 |
| `en_GB-southern_english_female-low` | fine-tuned from ryan (CC BY-NC-SA 4.0) |
| `en_US-amy-medium` | dataset license not stated (mimic3, "see URL") |
| `en_US-arctic-medium` | 11 of the 18 speakers have no license |
| `en_US-hfc_female-medium` | Hi-Fi CAPTAIN dataset is CC BY-NC-SA 4.0 |
| `en_US-hfc_male-medium` | Hi-Fi CAPTAIN dataset is CC BY-NC-SA 4.0 |
| `en_US-kusal-medium` | dataset license not stated (mimic2, "see URL") |
| `en_US-l2arctic-medium` | dataset is CC BY-NC 4.0 |
| `en_US-lessac-medium` | Blizzard 2013 terms (possibly non-commercial) |
| `en_US-libritts-high` | 904 unnamed speakers; license is fine (CC BY 4.0) |
| `en_US-libritts_r-medium` | fine-tuned from lessac |
| `en_US-ryan-high` | RyanSpeech dataset is CC BY-NC-SA 4.0 |
| `es_AR-daniela-high` | fine-tuned from lessac |
| `fa_IR-ganji-medium` | fine-tuned from an older Amir voice that was itself fine-tuned from lessac |
| `fa_IR-ganji_adabi-medium` | fine-tuned from an older Amir voice that was itself fine-tuned from lessac |
| `fr_FR-mls-medium` | 125 unnamed speakers; license is fine (CC BY 4.0) |
| `fr_FR-tom-medium` | AGPL-3.0 model, base model not stated |
| `he_IL-saspeech-medium` | dataset license not stated (OpenSLR 134, "see URL") |
| `hi_IN-pratham-medium` | dataset is CC BY-NC-SA 4.0 (AI4Bharat) |
| `hi_IN-priyamvada-medium` | dataset is CC BY-NC-SA 4.0 (AI4Bharat) |
| `hi_IN-rohan-medium` | dataset license only in a linked PDF (IndicTTS) |
| `id_ID-news_tts-medium` | dataset is CC BY-NC-SA 4.0 |
| `is_IS-bui-medium` | dataset license not stated (Talrómur, "see URL"; the corpus itself is likely CC BY 4.0, recheck) |
| `is_IS-salka-medium` | dataset license not stated (Talrómur, "see URL"; the corpus itself is likely CC BY 4.0, recheck) |
| `is_IS-steinn-medium` | dataset license not stated (Talrómur, "see URL"; the corpus itself is likely CC BY 4.0, recheck) |
| `is_IS-ugla-medium` | dataset license not stated ("see URL") |
| `it_IT-riccardo-x_low` | dataset license not stated (M-AILABS, "see URL") |
| `ja_JP-hi_fi_captain-medium` | Hi-Fi CAPTAIN dataset is CC BY-NC-SA 4.0 |
| `ja_JP-kokoro-medium` | phoneme type not verified yet (the engine speaks espeak phonemes only): run check-catalog.mjs, then include (CC0, base rdh) |
| `ka_GE-natia-medium` | dataset license only named as a LICENSE file (RHVoice) |
| `ko_KR-kss-medium` | dataset is CC BY-NC-SA 4.0 (KSS) |
| `ku_TR-berfin_renas-medium` | dataset is CC BY-NC 4.0; fine-tuned from lessac |
| `lb_LU-marylux-medium` | dataset is CC BY-NC-SA 4.0 |
| `lt_LT-reginute1-medium` | fine-tuned from ru_RU-irina, which is fine-tuned from lessac |
| `ml_IN-arjun-medium` | dataset license not stated (IndicTTS, "see URL") |
| `ml_IN-meera-medium` | dataset license not stated ("see URL") |
| `nl_NL-mls-medium` | 52 unnamed speakers; license is fine (CC BY 4.0) |
| `ru_RU-irina-medium` | dataset license unknown (RHVoice) |
| `ru_RU-ruslan-medium` | dataset is CC BY-NC-SA 4.0 |
| `sr_RS-serbski_institut-medium` | dataset is CC BY-NC-SA 4.0 |
| `sv_SE-lisa-medium` | MODEL_CARD names no dataset or license |
| `sw_CD-lanfrica-medium` | dataset license not stated ("see URL") |
| `th_TH-tsync2-medium` | dataset is CC BY-NC-SA 3.0 |
| `tr_TR-dfki-medium` | dataset is CC BY-NC-SA 4.0 |
| `uk_UA-mykyta-high` | MODEL_CARD names no base model |
| `uk_UA-oleksa-high` | MODEL_CARD names no base model |
| `uk_UA-tetiana-high` | MODEL_CARD names no base model |
| `uk_UA-ukrainian_tts-medium` | phoneme type text (the engine speaks espeak phonemes only); license is fine (CC0) |
| `ur_PK-aegis_female-medium` | MODEL_CARD names neither dataset nor base model (model MIT) |
| `ur_PK-fasih-medium` | fine-tuned from hi_IN-rohan, which is fine-tuned from lessac; dataset license not stated |
| `uz_UZ-cv30fd02-medium` | removed from piper-voices after the pinned revision; needs a newer espeak-ng (Piper 1.9) |
| `zh_CN-chaowen-medium` | phoneme type pinyin (the engine speaks espeak phonemes only); license is fine (CC0) |
| `zh_CN-huayan-medium` | fine-tuned from lessac; dataset license unknown |
| `zh_CN-xiao_ya-medium` | BZNSYP dataset is non-commercial |
