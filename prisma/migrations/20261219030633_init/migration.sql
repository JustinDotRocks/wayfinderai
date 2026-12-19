-- CreateEnum
CREATE TYPE "TripStatus" AS ENUM ('draft', 'confirmed', 'active', 'completed', 'cancelled');

-- CreateEnum
CREATE TYPE "TripObjective" AS ENUM ('fastest', 'fewest stops', 'accessible');

-- CreateEnum
CREATE TYPE "StopKind" AS ENUM ('origin', 'waypoint', 'destination');

-- CreateEnum
CREATE TYPE "ConstraintType" AS ENUM ('arrival deadline', 'stop order', 'max detour', 'budget', 'accessibility', 'fuel type', 'opening hours', 'visit duration');

-- CreateEnum
CREATE TYPE "ConstraintStrength" AS ENUM ('must', 'prefer');

-- CreateEnum
CREATE TYPE "ConstraintStatus" AS ENUM ('met', 'not met', 'not verified');

-- CreateEnum
CREATE TYPE "TripEventType" AS ENUM ('created', 'confirmed', 'changed', 'rerouted', 'deleted');

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trips" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "original_request" TEXT NOT NULL,
    "status" "TripStatus" NOT NULL DEFAULT 'draft',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "idempotency_key" TEXT,
    "objective" "TripObjective" NOT NULL,
    "feasible" BOOLEAN,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stops" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" "StopKind" NOT NULL,
    "query_text" TEXT NOT NULL,
    "category" TEXT,
    "planned_duration_min" INTEGER,

    CONSTRAINT "stops_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_constraints" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "type" "ConstraintType" NOT NULL,
    "strength" "ConstraintStrength" NOT NULL,
    "value_text" TEXT NOT NULL,
    "status" "ConstraintStatus" NOT NULL DEFAULT 'not verified',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_constraints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clarifications" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "question" TEXT NOT NULL,
    "options_json" JSONB NOT NULL,
    "answer" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clarifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_events" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "type" "TripEventType" NOT NULL,
    "detail_json" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preferences" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluation_events" (
    "id" UUID NOT NULL,
    "trip_id" UUID,
    "case_id" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "model_parameters" JSONB NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "tool_calls_json" JSONB NOT NULL,
    "outcome" TEXT NOT NULL,
    "error_type" TEXT,
    "est_cost" DECIMAL(65,30),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluation_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "trips_idempotency_key_key" ON "trips"("idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "stops_trip_id_position_key" ON "stops"("trip_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "preferences_session_id_key_key" ON "preferences"("session_id", "key");

-- AddForeignKey
ALTER TABLE "trips" ADD CONSTRAINT "trips_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stops" ADD CONSTRAINT "stops_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_constraints" ADD CONSTRAINT "trip_constraints_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "clarifications" ADD CONSTRAINT "clarifications_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_events" ADD CONSTRAINT "trip_events_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferences" ADD CONSTRAINT "preferences_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluation_events" ADD CONSTRAINT "evaluation_events_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;
