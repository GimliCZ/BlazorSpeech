# Piper voices

Generated from [catalog.json](catalog.json) by `tools/scaffold-voices.mjs`;
edit the catalog, not this file. Voices come from
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) at revision
`614fc090ceb399b07c52e6c9e4c8cc6523a44b9f`. Each package's LICENSE.md holds the voice's full MODEL_CARD.

"Base" is the model a voice was fine-tuned from: hifi_tts_92 is CC BY 4.0
(Hi-Fi TTS), rdh is CC0, kristin and bryce are public domain. A note marks
what the MODEL_CARD leaves open. Before publishing a package,
run `node voices/tools/check-catalog.mjs` (needs huggingface.co) and read the
MODEL_CARD yourself.

## Packaged voices (37)

| Language | Voice | Gender | Quality | License | Base | Package |
| --- | --- | --- | --- | --- | --- | --- |
| Afrikaans (South Africa) | Google |  | medium | CC BY-SA 4.0 (OpenSLR 32) | hifi_tts_92 | `BlazorSpeech.Voice.af_ZA-google-medium` |
| Bulgarian (Bulgaria) | Dimitar |  | medium | CC0 | rdh | `BlazorSpeech.Voice.bg_BG-dimitar-medium` |
| Bangla (Bangladesh) | Google |  | medium | CC BY-SA 4.0 (OpenSLR 37) and CMU license (CMU Indic) | hifi_tts_92 | `BlazorSpeech.Voice.bn_BD-google-medium` |
| Catalan (Spain) | Ona |  | medium | CC BY-SA 3.0 ES (UPC FestCat) | hifi_tts_92 | `BlazorSpeech.Voice.ca_ES-upc_ona-medium` |
| Czech (Czechia) | Jirka | male | medium | CC0 | hifi_tts_92 | `BlazorSpeech.Voice.cs_CZ-jirka-medium` |
| Czech (Czechia) | Kasandra | female | medium | CC BY 4.0 (Cassandra-Kasandra-piper-cz, Ondřej Šimek) (note: MODEL_CARD names no base model) |  | `BlazorSpeech.Voice.cs_CZ-kasandra-medium` |
| German (Germany) | Thorsten | male | medium | CC0 (Thorsten-Voice) | rdh | `BlazorSpeech.Voice.de_DE-thorsten-medium` |
| British English | Alba | female | medium | CC BY 4.0 (University of Edinburgh) | hifi_tts_92 | `BlazorSpeech.Voice.en_GB-alba-medium` |
| British English | Cori | female | high | Public domain (LibriVox) |  | `BlazorSpeech.Voice.en_GB-cori-high` |
| British English | Northern English | male | medium | CC BY-SA 4.0 (OpenSLR 83) | rdh | `BlazorSpeech.Voice.en_GB-northern_english_male-medium` |
| American English | Bryce | male | medium | Public domain (the speaker's own recordings) |  | `BlazorSpeech.Voice.en_US-bryce-medium` |
| American English | Hi-Fi TTS 92 | female | medium | CC BY 4.0 (Hi-Fi TTS) |  | `BlazorSpeech.Voice.en_US-hifi_tts_92-medium` |
| American English | Joe |  | medium | CC0 | rdh | `BlazorSpeech.Voice.en_US-joe-medium` |
| American English | John | male | medium | Public domain (LibriVox) | kristin | `BlazorSpeech.Voice.en_US-john-medium` |
| American English | Kristin | female | medium | Public domain (LibriVox) |  | `BlazorSpeech.Voice.en_US-kristin-medium` |
| American English | LJSpeech | female | medium | Public domain (LJ Speech) |  | `BlazorSpeech.Voice.en_US-ljspeech-medium` |
| American English | Mike |  | medium | CC0 | rdh | `BlazorSpeech.Voice.en_US-mike-medium` |
| American English | Norman | male | medium | Public domain (LibriVox) |  | `BlazorSpeech.Voice.en_US-norman-medium` |
| European Spanish | DaveFX |  | medium | CC0 | rdh | `BlazorSpeech.Voice.es_ES-davefx-medium` |
| European Spanish | Sharvard |  | medium | CC BY 3.0 (Spanish Harvard sentences) | hifi_tts_92 | `BlazorSpeech.Voice.es_ES-sharvard-medium` |
| Mexican Spanish | Ald |  | medium | Unlicense | rdh | `BlazorSpeech.Voice.es_MX-ald-medium` |
| Mexican Spanish | Claude |  | high | Apache-2.0 (HirCoir/Piper-TTS-Spanish) (note: MODEL_CARD names no base model) |  | `BlazorSpeech.Voice.es_MX-claude-high` |
| Estonian (Estonia) | News |  | medium | CC BY (Estonian news sentences corpus) | hifi_tts_92 | `BlazorSpeech.Voice.et_EE-news-medium` |
| Basque (Spain) | Antton |  | medium | CC BY 4.0 | rdh | `BlazorSpeech.Voice.eu_ES-antton-medium` |
| Basque (Spain) | Maider |  | medium | CC BY 4.0 | hifi_tts_92 | `BlazorSpeech.Voice.eu_ES-maider-medium` |
| Finnish (Finland) | Harri |  | medium | CC0 | rdh | `BlazorSpeech.Voice.fi_FI-harri-medium` |
| French (France) | SIWIS |  | medium | CC BY 4.0 (SIWIS) | hifi_tts_92 | `BlazorSpeech.Voice.fr_FR-siwis-medium` |
| Hungarian (Hungary) | Anna | female | medium | CC0 | hifi_tts_92 | `BlazorSpeech.Voice.hu_HU-anna-medium` |
| Armenian (Armenia) | Gor |  | medium | GPL-2.0 (davit312/piper-TTS-Armenian) | bryce | `BlazorSpeech.Voice.hy_AM-gor-medium` |
| Italian (Italy) | Serena | female | medium | CC BY 4.0 (serena-synthetic-it-27h) (note: trained on a synthetic dataset) |  | `BlazorSpeech.Voice.it_IT-serena-medium` |
| Polish (Poland) | Gosia | female | medium | CC0 | hifi_tts_92 | `BlazorSpeech.Voice.pl_PL-gosia-medium` |
| Brazilian Portuguese | Cadu |  | medium | CC0 | rdh | `BlazorSpeech.Voice.pt_BR-cadu-medium` |
| Brazilian Portuguese | Faber |  | medium | CC0 | hifi_tts_92 | `BlazorSpeech.Voice.pt_BR-faber-medium` |
| European Portuguese | Tugão |  | medium | CC0 | hifi_tts_92 | `BlazorSpeech.Voice.pt_PT-tugao-medium` |
| Russian (Russia) | Dmitri | male | medium | CC0 | hifi_tts_92 | `BlazorSpeech.Voice.ru_RU-dmitri-medium` |
| Slovak (Slovakia) | Lili | female | medium | CC0 | hifi_tts_92 | `BlazorSpeech.Voice.sk_SK-lili-medium` |
| Ukrainian (Ukraine) | Ukrainian TTS |  | medium | CC0 |  | `BlazorSpeech.Voice.uk_UA-ukrainian_tts-medium` |

## Not packaged (26)

| Voice | Why |
| --- | --- |
| `ar_JO-kareem-medium` | dataset license not stated ("see URL") |
| `cy_GB-bu_tts-medium` | fine-tuned from lessac |
| `cy_GB-gwryw_gogleddol-medium` | fine-tuned from lessac |
| `da_DK-talesyntese-medium` | fine-tuned from lessac |
| `de_DE-kerstin-low` | fine-tuned from ryan (CC BY-NC-SA 4.0) |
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
| `id_ID-news_tts-medium` | fine-tuned from lessac; dataset license not stated |
| `is_IS-salka-medium` | dataset license not stated (Talrómur, "see URL"; the corpus itself is likely CC BY 4.0, recheck) |
| `is_IS-ugla-medium` | dataset license not stated ("see URL") |
| `it_IT-paola-medium` | fine-tuned from lessac; dataset license not stated |
| `it_IT-riccardo-x_low` | dataset license not stated (M-AILABS, "see URL") |
| `nl_NL-pim-medium` | fine-tuned from lessac |
| `pl_PL-darkman-medium` | fine-tuned from lessac |
| `ru_RU-irina-medium` | fine-tuned from lessac; dataset license unknown (RHVoice) |
