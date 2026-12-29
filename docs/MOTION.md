# 화면 움직임

2026-12-30 나나 결정. 공개 코드에서 담백 디자인에 맞는 동작만 골라 **지금 있는 기능 위에 얹었다.** 자료, 저장, 서버 연결은 바꾸지 않았다.

## 지금 들어간 것

| 자리 | 바뀐 것 | 가져온 곳 |
|---|---|---|
| 접는 칸(`details`) 모두 | 누르면 높이가 부드럽게 바뀐다 | radix-ui/primitives의 방식을 본떠 새로 씀 |
| 오늘 화면, 할 일, 폰 화면 | 끝내기, 미루기, 칸 옮기기 뒤에 남은 줄과 칸이 새 자리로 미끄러진다 | motion의 배치 이동 방식을 본떠 새로 씀 |
| 예산 | 남은 돈이 세어지듯 바뀐다 | motion 코드, 쓰임은 magicui number-ticker |
| 업무 찾기 | 메뉴 이름도 찾고 Enter로 간다. ‘예사’ ‘ㅇㅅ’처럼 덜 친 글자로도 60자 이하의 짧은 이름을 찾는다 | cmdk의 점수 코드 |
| 설정 › 화면 설정 | ‘화면 움직임 끄기’. Windows에서 애니메이션을 꺼 두면 저절로 꺼진다 | |

- 사람이 누르거나 친 뒤 1.2초 안에만 움직인다. 뒤에서 자료를 맞출 때는 바로 바뀐다.
- 0.3초쯤이면 끝난다. 예산 숫자만 0.5초다. 창이 가려져 멈춰도 접기와 자리 옮기기는 시간이 지나면 원래 모양으로 돌아온다.

## 파일

| 파일 | 하는 일 |
|---|---|
| `app/plain-kit.js` | 가져온 코드를 묶은 것(88KB). 손으로 고치지 않는다 |
| `app/plain-motion.js` | 앱의 어느 기능에 붙일지. 고칠 때는 여기를 고친다 |
| `app/plain-kit-LICENSES.txt` | 이용 허락서(모두 MIT). 지우지 않는다 |
| `app/index.html` | 스크립트 두 줄과, 본문 스크립트 끝의 `plainMotion({...})` 한 곳 |
| `tools/plain-kit/` | 묶음의 원본. `npm ci && npm run build`로 다시 만든다. 프로그램에는 들어가지 않는다 |
| `tests/electron-motion.cjs` | 화면 검사 |

`renderHome`, `drawTodo`, `drawMapp`, `drawBudget`, `textHit`의 이름을 바꾸면 `plainMotion({...})` 줄도 함께 고친다.

## 담백 디자인(PR 107)을 만들 때 쓸 것

`PlainKit`에 이미 들어 있다. 눌러 보는 시안은 `docs/design/plain/motion/index.html`이다.

| 규칙 | 쓸 것 |
|---|---|
| 7. 메뉴는 아래로 펼친다 | `PlainKit.fold(요소, 열기)`, `PlainKit.accordionKeys(메뉴, 큰 메뉴 선택자)` |
| 8. 길어지는 묶음은 접을 수 있게 | `PlainKit.fold` |
| 9. 오늘 화면 꾸미기 | `renderHome`에 이미 붙어 있다. `data-hk`를 유지하면 새 화면에서도 움직인다 |
| 끝낸 일 묶음 | `PlainKit.move(상자, 바꾸는 함수)`. 줄에 `data-move`를 붙인다 |
| 파일 끌어다 놓기 | 지금 앱에 이미 있어 바꾸지 않았다. 새로 만들 곳에는 `PlainKit.dropzone` |

## 가져오지 않은 것

- echarts: 막대만 쓰는 화면이라 필요 없다.
- magicui의 번쩍이는 효과, react-toggle-dark-mode, anime: 담백 규칙과 맞지 않거나 하는 일이 겹친다.
- React 부품은 그대로 붙일 수 없어 필요한 부분만 옮겼다.
