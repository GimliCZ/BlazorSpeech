# Piper voices

Generated from [catalog.json](catalog.json) by `tools/scaffold-voices.mjs`;
edit the catalog, not this file. Voices come from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) at revision
`614fc090ceb399b07c52e6c9e4c8cc6523a44b9f`. Each package's LICENSE.md holds the voice's full MODEL_CARD.

A voice fine-tuned from another model also carries that model's terms; the
license column names both (attribution is due for CC BY and CC BY-SA). A note
marks what the MODEL_CARD leaves open. Before publishing a package,
run `node voices/tools/check-catalog.mjs` (needs huggingface.co) and read the
MODEL_CARD yourself.

## Packaged voices (57)

| Language | Voice | Gender | Quality | License | Package |
| --- | --- | --- | --- | --- | --- |
| Afrikaans (South Africa) | Google Afrikaans |  | medium | CC BY-SA 4.0 (OpenSLR 32); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.af_ZA-google-medium` |
| Bulgarian (Bulgaria) | Dimitar |  | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.bg_BG-dimitar-medium` |
| Bangla (Bangladesh) | Google Bangla |  | medium | CC BY-SA 4.0 (OpenSLR 37) and CMU license (CMU Indic); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.bn_BD-google-medium` |
| Catalan (Spain) | Ona |  | medium | CC BY-SA 3.0 ES (UPC FestCat); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.ca_ES-upc_ona-medium` |
| Czech (Czechia) | Jirka | male | medium | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.cs_CZ-jirka-medium` |
| Czech (Czechia) | Kasandra | female | medium | CC BY 4.0 (Cassandra-Kasandra-piper-cz, Ondřej Šimek) (note: MODEL_CARD names no base model) | `BlazorSpeech.Voice.cs_CZ-kasandra-medium` |
| German (Germany) | Thorsten | male | medium | CC0 (Thorsten-Voice); fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.de_DE-thorsten-medium` |
| Greek (Greece) | Rapunzelina | female | medium | CC0 (Greek single-speaker speech dataset) | `BlazorSpeech.Voice.el_GR-rapunzelina-medium` |
| British English | Alba | female | medium | CC BY 4.0 (University of Edinburgh); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.en_GB-alba-medium` |
| British English | Cori | female | high | Public domain (LibriVox) | `BlazorSpeech.Voice.en_GB-cori-high` |
| British English | Northern English | male | medium | CC BY-SA 4.0 (OpenSLR 83); fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.en_GB-northern_english_male-medium` |
| American English | Bryce | male | medium | Public domain (the speaker's own recordings) | `BlazorSpeech.Voice.en_US-bryce-medium` |
| American English | Hi-Fi TTS 92 | female | medium | CC BY 4.0 (Hi-Fi TTS) | `BlazorSpeech.Voice.en_US-hifi_tts_92-medium` |
| American English | Joe |  | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.en_US-joe-medium` |
| American English | John | male | medium | Public domain (LibriVox); fine-tuned from kristin (public domain) | `BlazorSpeech.Voice.en_US-john-medium` |
| American English | Kristin | female | medium | Public domain (LibriVox) | `BlazorSpeech.Voice.en_US-kristin-medium` |
| American English | LJSpeech | female | medium | Public domain (LJ Speech) | `BlazorSpeech.Voice.en_US-ljspeech-medium` |
| American English | Mike |  | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.en_US-mike-medium` |
| American English | Norman | male | medium | Public domain (LibriVox) | `BlazorSpeech.Voice.en_US-norman-medium` |
| European Spanish | DaveFX |  | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.es_ES-davefx-medium` |
| European Spanish | Sharvard |  | medium | CC BY 3.0 (Spanish Harvard sentences); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.es_ES-sharvard-medium` |
| Mexican Spanish | Ald |  | medium | Unlicense; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.es_MX-ald-medium` |
| Mexican Spanish | Claude |  | high | Apache-2.0 (HirCoir/Piper-TTS-Spanish) (note: MODEL_CARD names no base model) | `BlazorSpeech.Voice.es_MX-claude-high` |
| Estonian (Estonia) | News |  | medium | CC BY (Estonian news sentences corpus); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.et_EE-news-medium` |
| Basque (Spain) | Antton |  | medium | CC BY 4.0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.eu_ES-antton-medium` |
| Basque (Spain) | Maider |  | medium | CC BY 4.0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.eu_ES-maider-medium` |
| Persian (Iran) | Amir | male | medium | CC0 (datacula.com); fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.fa_IR-amir-medium` |
| Finnish (Finland) | Harri |  | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.fi_FI-harri-medium` |
| French (France) | SIWIS |  | medium | CC BY 4.0 (SIWIS); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.fr_FR-siwis-medium` |
| Gujarati (India) | Google Gujarati |  | medium | CC BY-SA 4.0 (OpenSLR 78); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.gu_IN-google-medium` |
| Hungarian (Hungary) | Anna | female | medium | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.hu_HU-anna-medium` |
| Armenian (Armenia) | Gor |  | medium | GPL-2.0 (davit312/piper-TTS-Armenian); fine-tuned from bryce (public domain) | `BlazorSpeech.Voice.hy_AM-gor-medium` |
| Italian (Italy) | Serena | female | medium | CC BY 4.0 (serena-synthetic-it-27h) (note: trained on a synthetic dataset) | `BlazorSpeech.Voice.it_IT-serena-medium` |
| Kazakh (Kazakhstan) | ISSAI |  | high | CC BY 4.0 (IS2AI Kazakh TTS) | `BlazorSpeech.Voice.kk_KZ-issai-high` |
| Kannada (India) | Google Kannada |  | medium | CC BY-SA 4.0 (OpenSLR 79); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.kn_IN-google-medium` |
| Latvian (Latvia) | Aivars | male | medium | CC0 (note: MODEL_CARD names no base model) | `BlazorSpeech.Voice.lv_LV-aivars-medium` |
| Malayalam (India) | Google Malayalam |  | medium | CC BY-SA 4.0 (OpenSLR 63); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.ml_IN-google-medium` |
| Marathi (India) | Google Marathi |  | medium | CC BY-SA 4.0 (OpenSLR 64); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.mr_IN-google-medium` |
| Flemish | RDH |  | medium | CC0 (r-dh/dutch-vl-tts) | `BlazorSpeech.Voice.nl_BE-rdh-medium` |
| Norwegian Bokmål (Norway) | NVCC |  | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.no_NO-nvcc-medium` |
| Polish (Poland) | Gosia | female | medium | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.pl_PL-gosia-medium` |
| Brazilian Portuguese | Cadu |  | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.pt_BR-cadu-medium` |
| Brazilian Portuguese | Faber |  | medium | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.pt_BR-faber-medium` |
| European Portuguese | Tugão |  | medium | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.pt_PT-tugao-medium` |
| Romanian (Romania) | Mihai | male | medium | CC0; fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.ro_RO-mihai-medium` |
| Russian (Russia) | Dmitri | male | medium | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.ru_RU-dmitri-medium` |
| Sinhala (Sri Lanka) | Google Sinhala |  | medium | CC BY-SA 4.0 (OpenSLR 30); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.si_LK-google-medium` |
| Slovak (Slovakia) | Lili | female | medium | CC0; fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.sk_SK-lili-medium` |
| Slovenian (Slovenia) | Artur | male | medium | CC BY 4.0 (artur_studio_tts) (note: MODEL_CARD names no base model) | `BlazorSpeech.Voice.sl_SI-artur-medium` |
| Albanian (Albania) | Edon | male | medium | CC0 (edonseki/folsh.ai); fine-tuned from rdh (CC0) | `BlazorSpeech.Voice.sq_AL-edon-medium` |
| Swedish (Sweden) | Alma | female | medium | CC BY 4.0 (NST Swedish TTS, Språkbanken) (note: MODEL_CARD names no base model) | `BlazorSpeech.Voice.sv_SE-alma-medium` |
| Swedish (Sweden) | NST |  | medium | CC0 (National Library of Norway, oai-nb-no-sbr-17) | `BlazorSpeech.Voice.sv_SE-nst-medium` |
| Tamil (India) | Google Tamil |  | medium | CC BY-SA 4.0 (OpenSLR 65); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.ta_IN-google-medium` |
| Telugu (India) | Google Telugu |  | medium | CC BY-SA 4.0 (OpenSLR 66); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.te_IN-google-medium` |
| Ukrainian (Ukraine) | Ukrainian TTS |  | medium | CC0 | `BlazorSpeech.Voice.uk_UA-ukrainian_tts-medium` |
| Uzbek (Uzbekistan) | Common Voice |  | medium | CC0 (Mozilla Common Voice 27.0); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.uz_UZ-cv30fd02-medium` |
| Vietnamese (Vietnam) | VAIS-1000 |  | medium | CC BY 4.0 (VAIS-1000); fine-tuned from hifi_tts_92 (CC BY 4.0, Hi-Fi TTS) | `BlazorSpeech.Voice.vi_VN-vais1000-medium` |

## Not packaged (52)

| Voice | Why |
| --- | --- |
| `ar_JO-kareem-medium` | dataset license not stated ("see URL") |
| `cy_GB-bu_tts-medium` | fine-tuned from lessac |
| `cy_GB-gwryw_gogleddol-medium` | fine-tuned from lessac |
| `da_DK-talesyntese-medium` | fine-tuned from lessac |
| `de_DE-kerstin-low` | fine-tuned from ryan (CC BY-NC-SA 4.0) |
| `el_GR-joy-medium` | dataset is CC BY-NC 4.0 |
| `en_GB-alan-medium` | fine-tuned from lessac |
| `en_GB-jenny_dioco-medium` | fine-tuned from lessac |
| `en_GB-southern_english_female-low` | fine-tuned from ryan (CC BY-NC-SA 4.0) |
| `en_US-amy-medium` | dataset license not stated (mimic3, "see URL") |
| `en_US-hfc_female-medium` | Hi-Fi CAPTAIN dataset is CC BY-NC-SA 4.0 |
| `en_US-hfc_male-medium` | Hi-Fi CAPTAIN dataset is CC BY-NC-SA 4.0 |
| `en_US-kusal-medium` | dataset license not stated (mimic2, "see URL") |
| `en_US-lessac-medium` | Blizzard 2013 terms (possibly non-commercial) |
| `en_US-ryan-high` | RyanSpeech dataset is CC BY-NC-SA 4.0 |
| `en_US-sam-medium` | fine-tuned from lessac |
| `es_AR-daniela-high` | fine-tuned from lessac |
| `fr_FR-tom-medium` | AGPL-3.0 model, base model not stated |
| `he_IL-saspeech-medium` | dataset license not stated (OpenSLR 134, "see URL") |
| `hi_IN-pratham-medium` | dataset is CC BY-NC-SA 4.0 (AI4Bharat) |
| `hi_IN-priyamvada-medium` | dataset is CC BY-NC-SA 4.0 (AI4Bharat) |
| `hi_IN-rohan-medium` | fine-tuned from lessac; dataset license only in a linked PDF (IndicTTS) |
| `id_ID-news_tts-medium` | fine-tuned from lessac; dataset license not stated |
| `is_IS-bui-medium` | dataset license not stated (Talrómur, "see URL"; the corpus itself is likely CC BY 4.0, recheck) |
| `is_IS-salka-medium` | dataset license not stated (Talrómur, "see URL"; the corpus itself is likely CC BY 4.0, recheck) |
| `is_IS-steinn-medium` | dataset license not stated (Talrómur, "see URL"; the corpus itself is likely CC BY 4.0, recheck) |
| `is_IS-ugla-medium` | dataset license not stated ("see URL") |
| `it_IT-paola-medium` | fine-tuned from lessac; dataset license not stated |
| `it_IT-riccardo-x_low` | dataset license not stated (M-AILABS, "see URL") |
| `ja_JP-hi_fi_captain-medium` | Hi-Fi CAPTAIN dataset is CC BY-NC-SA 4.0 |
| `ja_JP-kokoro-medium` | phoneme type not verified yet (the engine speaks espeak phonemes only): run check-catalog.mjs, then include (CC0, base rdh) |
| `ka_GE-natia-medium` | fine-tuned from lessac; dataset license not stated (RHVoice) |
| `ko_KR-kss-medium` | dataset is CC BY-NC-SA 4.0 (KSS) |
| `ku_TR-berfin_renas-medium` | dataset is CC BY-NC 4.0; fine-tuned from lessac |
| `lb_LU-marylux-medium` | dataset is CC BY-NC-SA 4.0; fine-tuned from lessac |
| `lt_LT-reginute1-medium` | fine-tuned from ru_RU-irina, which is fine-tuned from lessac |
| `ml_IN-arjun-medium` | dataset license not stated (IndicTTS, "see URL") |
| `ml_IN-meera-medium` | fine-tuned from lessac; dataset license not stated |
| `ne_NP-chitwan-medium` | fine-tuned from lessac |
| `ne_NP-google-medium` | fine-tuned from lessac |
| `nl_NL-pim-medium` | fine-tuned from lessac |
| `pl_PL-darkman-medium` | fine-tuned from lessac |
| `ru_RU-irina-medium` | fine-tuned from lessac; dataset license unknown (RHVoice) |
| `sr_RS-serbski_institut-medium` | dataset is CC BY-NC-SA 4.0; fine-tuned from lessac |
| `sw_CD-lanfrica-medium` | dataset license not stated ("see URL") |
| `th_TH-tsync2-medium` | dataset is CC BY-NC-SA 3.0 |
| `tr_TR-dfki-medium` | dataset is CC BY-NC-SA 4.0; fine-tuned from lessac |
| `ur_PK-aegis_female-medium` | MODEL_CARD names neither dataset nor base model (model MIT) |
| `ur_PK-fasih-medium` | fine-tuned from hi_IN-rohan, which is fine-tuned from lessac; dataset license not stated |
| `zh_CN-chaowen-medium` | fine-tuned from xiao_ya (BZNSYP, non-commercial) |
| `zh_CN-huayan-medium` | fine-tuned from lessac; dataset license unknown |
| `zh_CN-xiao_ya-medium` | BZNSYP dataset is non-commercial |
