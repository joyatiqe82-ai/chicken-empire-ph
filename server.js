require("dotenv").config();
const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const dbFile = path.join(__dirname, "data", "database.json");

app.use(express.json());
app.get('/api/payments/config-test', (req, res) => {
  res.json({ ok: true, test: 'MAIN SERVER ROUTE REACHED' });
});
app.use('/api/payments', require('./payment-module'));
console.log('PAYMENT MODULE MOUNTED');
app.use(express.static(path.join(__dirname, "public")));

function readDB() {
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });

  if (!fs.existsSync(dbFile)) {
    const initialDB = {
      users: [],
      tasks: [
        {
          id: "daily_checkin",
          title: "Daily Check-in",
          description: "Visit Chicken Empire PH daily.",
          reward: 10,
          category: "Daily"
        },
        {
          id: "read_rules",
          title: "Read Community Rules",
          description: "Read our community guidelines.",
          reward: 5,
          category: "Mission"
        },
        {
          id: "explore_app",
          title: "Explore the App",
          description: "Explore Chicken Empire PH.",
          reward: 5,
          category: "Mission"
        }
      ],
      transactions: []
    };

    fs.writeFileSync(dbFile, JSON.stringify(initialDB, null, 2));
  }

  return JSON.parse(fs.readFileSync(dbFile, "utf8"));
}

function saveDB(db) {
  const temp = dbFile + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(db, null, 2));
  fs.renameSync(temp, dbFile);
}

function todayPH() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function getDemoUser(db) {
  let user = db.users.find(u => u.id === "local-demo");

  if (!user) {
    user = {
      id: "local-demo",
      username: "Demo User",
      balance_centavos: 0,
      created_at: new Date().toISOString()
    };
    db.users.push(user);
  }

  return user;
}

app.get("/api/health", (req, res) => {
  res.json({ok:true, app:"Chicken Empire PH"});
});

app.get("/api/tasks", (req, res) => {
  const db = readDB();
  res.json({ok:true, tasks:db.tasks});
});

app.get("/api/dashboard", (req, res) => {
  const db = readDB();
  const user = getDemoUser(db);
  saveDB(db);

  res.json({
    ok: true,
    balance: user.balance_centavos / 100,
    transactions: db.transactions
      .filter(t => t.user_id === user.id)
      .slice(-20).reverse()
  });
});

app.post("/api/claim", (req, res) => {
  const { taskId } = req.body || {};

  if (typeof taskId !== "string") {
    return res.status(400).json({
      ok:false, message:"Invalid task."
    });
  }

  const db = readDB();
  const user = getDemoUser(db);
  const task = db.tasks.find(t => t.id === taskId);

  if (!task) {
    return res.status(404).json({
      ok:false, message:"Task not found."
    });
  }

  const date = todayPH();

  const alreadyClaimed = db.transactions.some(t =>
    t.user_id === user.id &&
    t.task_id === taskId &&
    t.claim_date === date
  );

  if (alreadyClaimed) {
    return res.status(409).json({
      ok:false, message:"You already claimed this task today."
    });
  }

  const amount = Math.round(Number(task.reward) * 100);

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return res.status(400).json({
      ok:false, message:"Invalid reward amount."
    });
  }

  user.balance_centavos += amount;

  db.transactions.push({
    id: Date.now().toString(),
    user_id: user.id,
    task_id: task.id,
    type: "task_reward",
    amount_centavos: amount,
    description: task.title,
    claim_date: date,
    created_at: new Date().toISOString()
  });

  saveDB(db);

  res.json({
    ok:true,
    message:"Reward claimed successfully!",
    reward:amount / 100,
    balance:user.balance_centavos / 100
  });
});


app.listen(PORT, "0.0.0.0", () => {
  console.log("================================");
  console.log(" CHICKEN EMPIRE PH");
  console.log("================================");
  console.log("Server running on port " + PORT);
  console.log("Database: Connected");
  console.log("http://127.0.0.1:" + PORT);
});
