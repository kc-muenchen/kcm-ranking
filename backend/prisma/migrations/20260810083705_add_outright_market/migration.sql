-- CreateTable
CREATE TABLE "outright_markets" (
    "id" TEXT NOT NULL,
    "tournamentId" TEXT NOT NULL,
    "tournamentName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "closesAtRound" INTEGER NOT NULL DEFAULT 3,
    "totalRounds" INTEGER,
    "roundsPlayed" INTEGER NOT NULL DEFAULT 0,
    "simulations" INTEGER NOT NULL DEFAULT 0,
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "winnerName" TEXT,

    CONSTRAINT "outright_markets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outright_runners" (
    "id" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "playerName" TEXT NOT NULL,
    "probability" DOUBLE PRECISION NOT NULL,
    "odds" DOUBLE PRECISION NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "matchesPlayed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "outright_runners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outright_bets" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "marketId" TEXT NOT NULL,
    "runnerId" TEXT NOT NULL,
    "playerName" TEXT NOT NULL,
    "stake" INTEGER NOT NULL,
    "odds" DOUBLE PRECISION NOT NULL,
    "potentialReturn" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "payout" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "outright_bets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outright_markets_tournamentId_key" ON "outright_markets"("tournamentId");

-- CreateIndex
CREATE INDEX "outright_markets_status_idx" ON "outright_markets"("status");

-- CreateIndex
CREATE UNIQUE INDEX "outright_runners_marketId_playerName_key" ON "outright_runners"("marketId", "playerName");

-- CreateIndex
CREATE INDEX "outright_bets_marketId_idx" ON "outright_bets"("marketId");

-- CreateIndex
CREATE INDEX "outright_bets_userId_idx" ON "outright_bets"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "outright_bets_userId_runnerId_key" ON "outright_bets"("userId", "runnerId");

-- AddForeignKey
ALTER TABLE "outright_runners" ADD CONSTRAINT "outright_runners_marketId_fkey" FOREIGN KEY ("marketId") REFERENCES "outright_markets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outright_bets" ADD CONSTRAINT "outright_bets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outright_bets" ADD CONSTRAINT "outright_bets_marketId_fkey" FOREIGN KEY ("marketId") REFERENCES "outright_markets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outright_bets" ADD CONSTRAINT "outright_bets_runnerId_fkey" FOREIGN KEY ("runnerId") REFERENCES "outright_runners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
