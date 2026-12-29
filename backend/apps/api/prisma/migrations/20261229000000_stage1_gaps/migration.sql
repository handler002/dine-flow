-- AlterTable
ALTER TABLE "staff_users" ADD COLUMN     "two_factor_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "two_factor_secret" TEXT;

-- CreateTable
CREATE TABLE "uploaded_media" (
    "id" TEXT NOT NULL,
    "restaurant_id" TEXT NOT NULL,
    "folder" TEXT NOT NULL DEFAULT 'menu',
    "mime_type" TEXT NOT NULL,
    "data_base64" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uploaded_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "uploaded_media_restaurant_id_created_at_idx" ON "uploaded_media"("restaurant_id", "created_at");

-- AddForeignKey
ALTER TABLE "uploaded_media" ADD CONSTRAINT "uploaded_media_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
