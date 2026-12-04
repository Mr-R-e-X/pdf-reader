CREATE TABLE "document_figures" (
	"document_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"png" "bytea" NOT NULL,
	CONSTRAINT "document_figures_document_id_seq_pk" PRIMARY KEY("document_id","seq")
);
--> statement-breakpoint
ALTER TABLE "document_blocks" ADD COLUMN "marks" jsonb;--> statement-breakpoint
ALTER TABLE "document_figures" ADD CONSTRAINT "document_figures_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;