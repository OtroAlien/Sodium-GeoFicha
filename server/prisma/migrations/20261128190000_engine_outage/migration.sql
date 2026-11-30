-- Detección de cortes del servicio: el motor guarda su último ciclo y el último corte detectado.
ALTER TABLE "CompanySettings" ADD COLUMN "engineHeartbeatAt" TIMESTAMP(3);
ALTER TABLE "CompanySettings" ADD COLUMN "outageFrom" TIMESTAMP(3);
ALTER TABLE "CompanySettings" ADD COLUMN "outageTo" TIMESTAMP(3);
