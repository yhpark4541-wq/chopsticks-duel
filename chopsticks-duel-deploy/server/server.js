const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "../public")));

app.get("/health", (req, res) => {
    res.status(200).send("CHOPSTICKS DUEL ONLINE");
});

const users = new Map();
const rooms = new Map();
const pendingInvites = new Map();

function sendOnlineList() {
    const list = [...users.entries()].map(([id, user]) => ({
        id,
        username: user.username,
        playing: Boolean(user.room)
    }));

    io.emit("online-list", list);
}

function makeGame() {
    const first = Math.random() < 0.5 ? 0 : 1;

    return {
        board: [
            [1, 1, 1, 1, 1],
            [1, 1, 1, 1, 1]
        ],
        turn: first,
        first,
        reviveUsed: false,
        extraUsed: false,
        extraArmed: false,
        firstExtraPending: true,
        firstExtraActive: false,
        gameOver: false,
        logs: [
            "🪙 동전 던지기 결과: PLAYER " + (first + 1) + " 선공!"
        ]
    };
}

function living(board, side) {
    return board[side].filter(x => x > 0).length;
}

function addLog(game, message) {
    game.logs.unshift(message);
    game.logs = game.logs.slice(0, 30);
}

function sendGameState(room) {
    const game = room.game;

    room.players.forEach((id, side) => {
        const socket = io.sockets.sockets.get(id);
        if (!socket) return;

        socket.emit("game-state", {
            state: game,
            side,
            opponentName: users.get(room.players[1 - side])?.username || "상대",
            myName: users.get(id)?.username || "나"
        });
    });
}

function finishAction(room, side) {
    const game = room.game;

    if (living(game.board, 0) === 0 || living(game.board, 1) === 0) {
        game.gameOver = true;

        const winner = living(game.board, 0) === 0 ? 1 : 0;

        addLog(game, "🏆 PLAYER " + (winner + 1) + " 승리!");
        return;
    }

    if (side === game.first) {
        if (game.firstExtraPending) {
            game.firstExtraPending = false;
            game.firstExtraActive = true;

            addLog(game, "⚡ 선공 첫 행동 완료! 자동 연속 턴 발동!");
            return;
        }

        if (game.firstExtraActive) {
            game.firstExtraActive = false;
            game.turn = 1 - side;
            addLog(game, "➡️ 선공 연속 행동 종료! 후공 차례!");
            return;
        }
    }

    if (game.extraArmed && side !== game.first) {
        game.extraArmed = false;
        game.extraUsed = true;

        addLog(game, "⚡ 후공 연속 턴 발동!");
        return;
    }

    game.turn = 1 - side;
}

function getRoom(socket) {
    const user = users.get(socket.id);
    if (!user || !user.room) return null;

    const room = rooms.get(user.room);
    if (!room) return null;

    const side = room.players.indexOf(socket.id);
    if (side === -1) return null;

    return { room, side };
}

function removeRoom(room, disconnectedId) {
    if (!room) return;

    room.players.forEach(id => {
        const user = users.get(id);
        if (user) user.room = null;

        if (id !== disconnectedId) {
            io.to(id).emit("opponent-left");
        }
    });

    rooms.delete(room.id);
    sendOnlineList();
}

io.on("connection", socket => {
    console.log("접속:", socket.id);

    socket.on("login", username => {
        const name = String(username || "").trim().slice(0, 16);

        if (!name) {
            socket.emit("login-error", "닉네임을 입력해 줘.");
            return;
        }

        users.set(socket.id, {
            username: name,
            room: null
        });

        socket.emit("login-success", name);
        sendOnlineList();
    });

    socket.on("invite", targetId => {
        const sender = users.get(socket.id);
        const target = users.get(targetId);

        if (!sender || !target) return;
        if (socket.id === targetId) return;

        if (sender.room || target.room) {
            socket.emit("notice", "이미 대전 중인 플레이어가 있어.");
            return;
        }

        if (pendingInvites.has(targetId)) {
            socket.emit("notice", "상대가 다른 초대를 받고 있어.");
            return;
        }

        pendingInvites.set(targetId, socket.id);

        io.to(targetId).emit("incoming-invite", {
            fromId: socket.id,
            fromName: sender.username
        });

        socket.emit("notice", target.username + "에게 도전을 신청했어.");
    });

    socket.on("accept-invite", () => {
        const fromId = pendingInvites.get(socket.id);

        if (!fromId) return;

        const sender = users.get(fromId);
        const receiver = users.get(socket.id);

        pendingInvites.delete(socket.id);

        if (!sender || !receiver || sender.room || receiver.room) {
            socket.emit("notice", "대전을 시작할 수 없어.");
            io.to(fromId).emit("notice", "대전 신청이 취소됐어.");
            return;
        }

        const roomId = crypto.randomUUID();

        const room = {
            id: roomId,
            players: [fromId, socket.id],
            game: makeGame()
        };

        rooms.set(roomId, room);

        sender.room = roomId;
        receiver.room = roomId;

        const senderSocket = io.sockets.sockets.get(fromId);
        const receiverSocket = socket;

        if (senderSocket) senderSocket.join(roomId);
        receiverSocket.join(roomId);

        io.to(fromId).emit("match-start");
        socket.emit("match-start");

        sendOnlineList();
        sendGameState(room);
    });

    socket.on("decline-invite", () => {
        const fromId = pendingInvites.get(socket.id);

        if (!fromId) return;

        pendingInvites.delete(socket.id);
        io.to(fromId).emit("notice", "상대가 대전을 거절했어.");
    });

    socket.on("game-action", action => {
        const result = getRoom(socket);
        if (!result) return;

        const { room, side } = result;
        const game = room.game;

        if (game.gameOver || game.turn !== side) return;
        if (!action || typeof action !== "object") return;

        const own = game.board[side];

        if (action.type === "move") {
            const sourceIndex = Number(action.sourceIndex);
            const targetIndex = Number(action.targetIndex);
            const targetSide = action.targetSide === "self" ? side : 1 - side;
            const targetBoard = game.board[targetSide];
            const amount = Number(action.amount);

            if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex > 4) return;
            if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex > 4) return;
            if (!Number.isInteger(amount) || amount < 1) return;
            if (own[sourceIndex] <= 0 || amount > own[sourceIndex]) return;
            if (targetBoard[targetIndex] <= 0) return;

            let increase = amount;

            if (targetSide !== side) {
                const distance = Math.abs(sourceIndex - targetIndex);
                increase = distance <= 1 ? amount : 1;
            }

            const next = targetBoard[targetIndex] + increase;

            if (next >= 5) {
                targetBoard[targetIndex] = 0;
                addLog(game, "💥 PLAYER " + (targetSide + 1) + "의 " + (targetIndex + 1) + "번 손가락 사망!");
            } else {
                targetBoard[targetIndex] = next;
                addLog(game, "👆 PLAYER " + (targetSide + 1) + "의 " + (targetIndex + 1) + "번 손가락: " + next);
            }

            finishAction(room, side);
            sendGameState(room);
            return;
        }

        if (action.type === "revive") {
            if (side !== game.first || game.reviveUsed) return;

            const sourceIndex = Number(action.sourceIndex);
            const targetIndex = Number(action.targetIndex);

            if (!Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex > 4) return;
            if (!Number.isInteger(targetIndex) || targetIndex < 0 || targetIndex > 4) return;
            if (sourceIndex === targetIndex) return;
            if (own[sourceIndex] <= 0 || own[targetIndex] !== 0) return;

            own[sourceIndex]--;
            own[targetIndex] = 1;

            game.reviveUsed = true;

            addLog(game, "💚 PLAYER " + (side + 1) + " 부활 능력 사용!");

            finishAction(room, side);
            sendGameState(room);
            return;
        }

        if (action.type === "extra") {
            if (side === game.first || game.extraUsed || game.extraArmed) return;

            game.extraArmed = true;

            addLog(game, "⚡ 후공이 연속 턴을 예약했어.");
            sendGameState(room);
        }
    });

    socket.on("leave-game", () => {
        const result = getRoom(socket);
        if (!result) return;

        removeRoom(result.room, socket.id);
        socket.leave(result.room.id);
    });

    socket.on("disconnect", () => {
        const result = getRoom(socket);

        if (result) {
            removeRoom(result.room, socket.id);
        }

        for (const [targetId, fromId] of pendingInvites.entries()) {
            if (targetId === socket.id || fromId === socket.id) {
                pendingInvites.delete(targetId);

                if (targetId !== socket.id) {
                    io.to(targetId).emit("notice", "대전 신청자가 접속을 종료했어.");
                }
            }
        }

        users.delete(socket.id);
        sendOnlineList();

        console.log("연결 종료:", socket.id);
    });
});

server.listen(PORT, "0.0.0.0", () => {
    console.log("CHOPSTICKS DUEL 서버 실행 중: " + PORT);
});
