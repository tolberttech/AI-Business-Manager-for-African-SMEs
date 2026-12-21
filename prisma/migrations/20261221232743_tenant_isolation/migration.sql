-- Tenant isolation enforced by PostgreSQL.
-- Every tenant request runs in a transaction that switches to abm_tenant and sets
-- app.business_id (see src/server/db.ts). With no business set, no row is visible.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'abm_tenant') THEN
    CREATE ROLE abm_tenant NOLOGIN;
  END IF;
  IF NOT pg_has_role(current_user, 'abm_tenant', 'SET') THEN
    EXECUTE format('GRANT abm_tenant TO %I WITH SET TRUE', current_user);
  END IF;
END $$;

DO $$ BEGIN EXECUTE format('GRANT USAGE ON SCHEMA %I TO abm_tenant', current_schema()); END $$;

CREATE FUNCTION app_business_id() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.business_id', true), '') $$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    WHERE c.table_schema = current_schema() AND c.column_name = 'businessId'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I TO abm_tenant USING ("businessId" = app_business_id()) WITH CHECK ("businessId" = app_business_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO abm_tenant', t);
  END LOOP;
END $$;

ALTER TABLE "Business" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "Business" TO abm_tenant
  USING (id = app_business_id()) WITH CHECK (id = app_business_id());
GRANT SELECT, UPDATE ON "Business" TO abm_tenant;

-- Tenants may see the names of their own members, and nothing else about users.
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_members ON "user" FOR SELECT TO abm_tenant
  USING (EXISTS (SELECT 1 FROM "Membership" m WHERE m."userId" = "user".id AND m."businessId" = app_business_id()));
GRANT SELECT (id, name, email, image) ON "user" TO abm_tenant;

-- Audit history is append-only for tenants; billing state is read-only.
REVOKE UPDATE, DELETE ON "AuditLog" FROM abm_tenant;
REVOKE INSERT, UPDATE, DELETE ON "Subscription", "BillingPayment" FROM abm_tenant;

-- Last line of defence for financial invariants.
ALTER TABLE "Invoice" ADD CONSTRAINT invoice_amounts CHECK (total >= 0 AND "amountPaid" >= 0 AND "amountPaid" <= total);
ALTER TABLE "Bill" ADD CONSTRAINT bill_amounts CHECK (total >= 0 AND "amountPaid" >= 0 AND "amountPaid" <= total);
ALTER TABLE "Payment" ADD CONSTRAINT payment_positive CHECK (amount > 0);
ALTER TABLE "BillPayment" ADD CONSTRAINT bill_payment_positive CHECK (amount > 0);
ALTER TABLE "Loan" ADD CONSTRAINT loan_outstanding CHECK (outstanding >= 0 AND outstanding <= principal);
ALTER TABLE "Product" ADD CONSTRAINT product_stock CHECK (quantity >= 0 AND "costPrice" >= 0 AND "salePrice" >= 0);
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT po_received CHECK (received >= 0 AND received <= quantity);
ALTER TABLE "ExchangeRate" ADD CONSTRAINT rate_positive CHECK (rate > 0);
ALTER TABLE "PerformanceReview" ADD CONSTRAINT review_rating CHECK (rating BETWEEN 1 AND 5);
