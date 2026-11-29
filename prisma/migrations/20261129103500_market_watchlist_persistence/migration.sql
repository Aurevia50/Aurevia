CREATE TABLE "MarketWatchlist" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbols" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "selectedSymbol" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketWatchlist_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketWatchlist_userId_name_key" ON "MarketWatchlist"("userId", "name");
CREATE INDEX "MarketWatchlist_userId_position_idx" ON "MarketWatchlist"("userId", "position");

ALTER TABLE "MarketWatchlist"
ADD CONSTRAINT "MarketWatchlist_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
