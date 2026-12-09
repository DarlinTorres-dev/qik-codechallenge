-- La imagen de postgres lo ejecuta solo cuando el volumen de datos se crea por primera vez.
-- La base de datos principal (POSTGRES_DB) la crea la propia imagen; aquí se añade una base
-- aislada para las pruebas e2e, de modo que las pruebas nunca toquen los datos de desarrollo.
CREATE DATABASE qik_ledger_test;
