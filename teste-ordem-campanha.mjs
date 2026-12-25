// Regressão isolada, também executada por teste-regras.mjs.
import assert from 'node:assert/strict';
import { planoAnuncios } from './supabase/functions/_shared/anuncios.ts';

const campanhas = [{ id: 81, utm_campaign: 'ficticia-a' }, { id: 82, utm_campaign: 'ficticia-b' }];
const anuncio = { plataforma: 'meta', conta: 'act_1', id: '81', moeda: 'BRL' };
const gastos = [{ ...anuncio, nome: 'ficticia-a', dia: '2026-12-05', valor: 10 },
  { ...anuncio, nome: 'ficticia-b', dia: '2026-12-06', valor: 20 }];
const plano = (linhas) => planoAnuncios('meta', linhas, campanhas, [], 'BRL');
assert.deepEqual(plano(gastos), plano([...gastos].reverse()), 'F2 R3: inverter os dias do mesmo ID externo não pode trocar campanha nem totais');
console.log('ok — F2 R3: colisão por ordem (regressão isolada)');
