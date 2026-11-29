CHOPSTICKS DUEL - 배포용 프로젝트

폴더 구성
- public/index.html : 기존 모바일 대응 화면과 닉네임 입력 화면
- server/server.js : 기존 Socket.IO 온라인 서버
- package.json : 실행 설정

중요
- 계정/비밀번호 회원가입 기능은 없습니다.
- 닉네임 입력은 유지되어 있습니다.
- 이 프로젝트는 Render 같은 Node.js Web Service에 배포할 수 있습니다.

Render 설정
1. 프로젝트 전체를 GitHub 저장소에 올립니다.
2. Render에서 New > Web Service를 선택하고 저장소를 연결합니다.
3. Root Directory는 비워 둡니다.
4. Build Command: npm install
5. Start Command: npm start
6. Health Check Path: /health
7. 배포가 끝나면 발급된 https://....onrender.com 주소로 접속합니다.

무료 플랜 주의
Render 무료 웹 서비스는 15분 동안 HTTP 요청이나 기존 WebSocket 메시지가 없으면 잠들 수 있습니다.
다음 접속 때 다시 켜지는 데 약 1분 걸릴 수 있으므로 '항상 즉시 접속'을 보장하지 않습니다.
계속 켜 두려면 유료 상시 실행 플랜이 필요합니다. 결제나 계정 설정은 보호자와 확인하세요.

현재 게임은 서버 메모리에 접속자와 대전 상태를 보관합니다.
서버가 재시작되면 진행 중인 대전은 초기화됩니다.
