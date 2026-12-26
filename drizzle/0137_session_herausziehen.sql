-- Ticket 268, ADR 0011: Zieht die Person eine Session aus ihrem Thema auf die oberste Ebene, gehören ihre Konzepte danach
-- der Session. Zurück in einem Thema gehen sie ins Thema.
GRANT UPDATE (session_id) ON konzept TO turned_app;
