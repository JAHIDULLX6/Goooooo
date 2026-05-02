module.exports = function ({ api, models }) {
    const fs = require("fs");
    const Users = require("./controllers/users")({ models, api });
    const Threads = require("./controllers/threads")({ models, api });
    const Currencies = require("./controllers/currencies")({ models });
    const logger = require("../utils/log.js");
    const moment = require("moment-timezone");

    const box = (title, body) =>
`╭─── ${title} ───╮\n\n${body}\n\n╰─────────────────╯`;

    let day = moment.tz("Asia/Dhaka").day();
    const checkttDataPath = __dirname + '/../src/commands/checktuongtac/';

    /* ================= DAILY / WEEKLY TOP ================= */

    setInterval(async () => {
        const day_now = moment.tz("Asia/Dhaka").day();
        const _ADMINIDs = [...(global.config.NDH || []), ...(global.config.ADMINBOT || [])];

        try {
            if (day !== day_now) {
                day = day_now;

                // FIX: Directory exist check
                if (!fs.existsSync(checkttDataPath)) return;

                const checkttData = fs.readdirSync(checkttDataPath).filter(file => {
                    const id = file.replace('.json', '');
                    return _ADMINIDs.includes(id) || global.data.allThreadID.includes(id);
                });

                for (const checkttFile of checkttData) {
                    try { // FIX: per-file try-catch
                        const checktt = JSON.parse(fs.readFileSync(checkttDataPath + checkttFile));
                        // FIX: null safety for checktt.day
                        if (!checktt || !Array.isArray(checktt.day)) continue;

                        let storage = [], count = 1;
                        for (const item of checktt.day) {
                            const name = await Users.getNameUser(item.id).catch(() => "Unknown") || "Unknown";
                            storage.push({ ...item, name });
                        }

                        storage.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

                        const body = storage.slice(0, 10)
                            .map(i => `${count++}. ${i.name} → ${i.count} msgs`)
                            .join("\n");

                        api.sendMessage(
                            box("🔥 DAILY TOP CHAT", body),
                            checkttFile.replace(".json", "")
                        );

                        checktt.day.forEach(e => e.count = 0);
                        checktt.time = day_now;
                        fs.writeFileSync(checkttDataPath + checkttFile, JSON.stringify(checktt, null, 4));
                    } catch (fileErr) {
                        logger(`Daily top error for ${checkttFile}: ${fileErr.message}`, 'error');
                    }
                }

                /* Weekly Reset */
                if (day_now === 1) {
                    for (const checkttFile of checkttData) {
                        try {
                            const checktt = JSON.parse(fs.readFileSync(checkttDataPath + checkttFile));
                            if (!checktt || !Array.isArray(checktt.week)) continue;

                            let storage = [], count = 1;
                            for (const item of checktt.week) {
                                const name = await Users.getNameUser(item.id).catch(() => "Unknown") || "Unknown";
                                storage.push({ ...item, name });
                            }

                            storage.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

                            const body = storage.slice(0, 10)
                                .map(i => `${count++}. ${i.name} → ${i.count} msgs`)
                                .join("\n");

                            api.sendMessage(
                                box("👑 WEEKLY TOP CHAT", body),
                                checkttFile.replace(".json", "")
                            );

                            checktt.week.forEach(e => e.count = 0);
                            fs.writeFileSync(checkttDataPath + checkttFile, JSON.stringify(checktt, null, 4));
                        } catch (weekErr) {
                            logger(`Weekly top error for ${checkttFile}: ${weekErr.message}`, 'error');
                        }
                    }
                }

                global.client.sending_top = false;
            }
        } catch (e) {
            logger(`Top chat interval error: ${e.message}`, 'error');
        }
    }, 1000 * 60);

    /* ================= LOAD DATABASE ================= */

    (async function () {
        try {
            logger("Loading environment...", "[ SYSTEM ]");
            const threads = await Threads.getAll();
            const users = await Users.getAll(["userID", "name", "data"]);
            const currencies = await Currencies.getAll(["userID"]);

            for (const t of threads) {
                const id = String(t.threadID);
                global.data.allThreadID.push(id);
                global.data.threadData.set(id, t.data || {});
                global.data.threadInfo.set(id, t.threadInfo || {});
            }
            for (const u of users) {
                const id = String(u.userID);
                global.data.allUserID.push(id);
                if (u.name) global.data.userName.set(id, u.name);
            }
            for (const c of currencies)
                global.data.allCurrenciesID.push(String(c.userID));

            logger("Environment loaded successfully", "[ SYSTEM ]");
        } catch (err) {
            logger(`Failed to load environment: ${err.message}`, "ERROR");
        }
    })();

    logger(
        `[ ${global.config.PREFIX} ] • ${global.config.BOTNAME || ""}`,
        "[ BOT ONLINE ]"
    );

    /* ================= HANDLERS ================= */

    const handleCommand = require("./handle/handleCommand")({ api, models, Users, Threads, Currencies });
    const handleCommandEvent = require("./handle/handleCommandEvent")({ api, models, Users, Threads, Currencies });
    const handleReply = require("./handle/handleReply")({ api, models, Users, Threads, Currencies });
    const handleReaction = require("./handle/handleReaction")({ api, models, Users, Threads, Currencies });
    const handleEvent = require("./handle/handleEvent")({ api, models, Users, Threads, Currencies });
    const handleCreateDatabase = require("./handle/handleCreateDatabase")({ api, Threads, Users, Currencies, models });

    /* ================= EVENT ROUTER ================= */

    return (event) => {
        //  FIX: null event guard
        if (!event || !event.type) return;

        switch (event.type) {
            case "message":
            case "message_reply":
            case "message_unsend":
                // FIX: Each handler wrapped separately - one fail won't break others
                try { handleCreateDatabase({ event }); } catch (e) { logger(`handleCreateDatabase error: ${e.message}`, 'error'); }
                try { handleCommand({ event }); } catch (e) { logger(`handleCommand error: ${e.message}`, 'error'); }
                try { handleReply({ event }); } catch (e) { logger(`handleReply error: ${e.message}`, 'error'); }
                try { handleCommandEvent({ event }); } catch (e) { logger(`handleCommandEvent error: ${e.message}`, 'error'); }
                break;

            case "event":
                try { handleEvent({ event }); } catch (e) { logger(`handleEvent error: ${e.message}`, 'error'); }
                break;

            case "message_reaction": {
                try {
                    const BOT_ID = api.getCurrentUserID();
                    const ADMIN_IDS = [
                        ...(global.config.ADMINBOT || []),
                        ...(global.config.NDH || [])
                    ];
                    const reactConfig = global.config.reactBy || {};
                    const deleteReacts = reactConfig.delete || [];
                    const kickReacts = reactConfig.kick || [];

                    if (!event.messageID || !event.reaction || !ADMIN_IDS.includes(event.userID)) {
                        handleReaction({ event });
                        break;
                    }

                    const reaction = event.reaction;

                    if (deleteReacts.includes(reaction)) {
                        if (event.senderID && event.senderID !== BOT_ID) break;
                        api.unsendMessage(event.messageID);
                        break;
                    }

                    if (kickReacts.includes(reaction)) {
                        const targetID = event.senderID;
                        if (!targetID || targetID === BOT_ID) break;
                        api.removeUserFromGroup(targetID, event.threadID);
                        break;
                    }

                    handleReaction({ event });
                } catch (err) {
                    logger(`Reaction error: ${err.message}`, 'error');
                    try { handleReaction({ event }); } catch (_) {}
                }
                break;
            }
        }
    };
};
