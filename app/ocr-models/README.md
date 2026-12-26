# 손글씨 쪽지 읽기 모델

손으로 쓴 쪽지를 이 PC 안에서 읽는 데 쓰는 모델입니다. 프로그램은 이 파일들을 설치 폴더에서만 읽습니다. 내려받지 않고, 읽은 그림이나 글을 밖으로 보내지도 않습니다.

| 파일 | 하는 일 | 출처(허깅페이스 공식 저장소) | SHA-256 |
|---|---|---|---|
| `ko-det.onnx` | 그림에서 글 줄 찾기 | `PaddlePaddle/PP-OCRv5_mobile_det_onnx`의 `inference.onnx` (e6f4fa85) | `a431985659dc921974177a95adcfbb90fd9e51989a5e04d70d0b75f597b6e61d` |
| `ko-rec.onnx` | 한국어 글자 읽기 | `PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx`의 `inference.onnx` (5c6f574b) | `92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08` |
| `ko-dict.txt` | 글자표(11,945자) | 위 한국어 저장소 `inference.yml`의 `character_dict`를 한 줄에 한 글자로 옮긴 것 | 검사에서 글자 수를 확인 |

- 모델은 PaddleOCR(PP-OCRv5)의 것이고 Apache License 2.0을 따릅니다. 전문은 이 폴더의 `LICENSE`에 있습니다. 모델 파일은 고치지 않고 이름만 바꿨습니다.
- 모델을 돌리는 부품은 `onnxruntime-web`(MIT)입니다. 그래픽 장치나 망을 쓰지 않고 wasm으로만 돕니다.
- 모델을 바꿀 때는 위 표의 SHA-256과 `tests/hand-read.test.cjs`의 값을 함께 고칩니다.
