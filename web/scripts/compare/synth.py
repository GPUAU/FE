"""Synthetic market data for local UI checks (not real prices)."""
import random, json, datetime as dt
random.seed(7)
P = {  # provider: (regions [(code,country)], models {model: base $/gpu-h})
 'AWS': ([('us-east-1','US'),('us-west-2','US'),('ap-northeast-2','KR')], {'H100':6.9,'H200':7.9,'B200':11.2,'B300':13.5}),
 'Azure': ([('eastus','US'),('koreacentral','KR'),('westeurope','NL')], {'H100':7.4,'H200':8.4,'GB200':12.8}),
 'Verda': ([('FIN-01','FI'),('ICE-01','IS')], {'H100':2.3,'H200':2.9,'B200':3.9,'B300':4.9}),
 'Nebius': ([('eu-north1','FI'),('us-central1','US')], {'H100':2.95,'H200':3.5,'B200':5.5,'GB200':6.2}),
 'Oracle': ([('us-ashburn-1','US'),('ap-seoul-1','KR')], {'H100':10.0,'H200':10.5,'B200':14.0}),
 'Scaleway': ([('fr-par-2','FR')], {'H100':2.73}),
 'Hyperstack': ([('CANADA-1','CA'),('NORWAY-1','NO')], {'H100':2.4,'H200':3.5}),
}
DAYS = 120
today = dt.date(2026, 12, 2)
out = ["BEGIN;"]
q = lambda s: "NULL" if s is None else "'" + str(s).replace("'", "''") + "'"
out.append("INSERT INTO exchange_rate (source_id,base_currency,quote_currency,rate,reference_date,collected_at,source_url) SELECT source_id,'USD','KRW',r,d,d+time '11:05','https://www.koreaexim.go.kr' FROM data_source, (VALUES " +
           ",".join(f"({1380+30*__import__('math').sin(i/9)+i*0.4:.2f},date '{today-dt.timedelta(days=DAYS-i)}')" for i in range(DAYS+1)) +
           ") v(r,d) WHERE source_name='koreaexim_exchange_api';")
for i in range(DAYS + 1):
    d = today - dt.timedelta(days=DAYS - i)
    out.append(f"INSERT INTO collection_run (started_at,finished_at,run_status,trigger_type,collector_version) VALUES ('{d} 01:00+00','{d} 01:20+00','{'partial_failure' if i%17==5 else 'success'}','scheduled','synthetic');")
gpus = {'H100':8,'H200':8,'B200':8,'B300':8,'GB200':4}
vram = {'H100':80,'H200':141,'B200':180,'B300':288,'GB200':186}
obs_n = 0
for prov, (regions, models) in P.items():
    for model, base in models.items():
        for rc, cc in regions:
            pname = f"{prov} {model} x{gpus[model]} ({rc})"
            out.append(f"""INSERT INTO product (provider_id,gpu_model_id,sku,original_product_name,original_model_name,system_type,service_option,gpu_count,vram_gb_per_gpu,vcpu_count,ram_gb,spec_scope,intra_node_interconnect,interconnect_status,region_code,country_code)
SELECT provider_id,gpu_model_id,{q(prov.lower()+'-'+model.lower()+'-8x')},{q(pname)},{q('NVIDIA '+model)},'instance','standard',{gpus[model]},{vram[model]},{gpus[model]*24},{gpus[model]*256},'instance',NULL,'unconfirmed',{q(rc)},{q(cc)} FROM provider, gpu_model WHERE provider_name={q(prov)} AND model_name={q(model)};""")
            reg = 1.0 + (0.12 if cc == 'KR' else 0) + random.uniform(-0.05, 0.08)
            offers = [('on_demand', None, None, 1.0)]
            if prov in ('AWS','Azure','Nebius','Verda'): offers.append(('spot', None, None, random.uniform(0.35, 0.6)))
            for m, disc in ((12, random.uniform(0.18, 0.3)), (36, random.uniform(0.38, 0.5))):
                if prov != 'Scaleway': offers.append(('commitment', 'Reserved' if prov=='AWS' else 'Commitment', m, 1-disc))
            for ct, cpt, months, mult in offers:
                out.append(f"""INSERT INTO offer (product_id,contract_type,contract_product_type,commitment_months,payment_option) SELECT max(product_id),{q(ct)},{q(cpt)},{months or 'NULL'},{q('no_upfront' if months else None)} FROM product;""")
                price = base * reg * mult
                start = random.randint(0, 40) if random.random() < 0.3 else 0
                for i in range(start, DAYS + 1, 3 if ct != 'spot' else 1):
                    d = today - dt.timedelta(days=DAYS - i)
                    if ct == 'spot': price = max(base*0.2, price * (1 + random.uniform(-0.04, 0.04)))
                    elif random.random() < 0.03: price *= random.choice([0.92, 0.95, 1.04])
                    obs_n += 1
                    hourly = price * gpus[model]
                    out.append(f"""WITH o AS (SELECT max(offer_id) id, (SELECT product_id FROM offer WHERE offer_id=(SELECT max(offer_id) FROM offer)) pid FROM offer),
t AS (SELECT target_id FROM collection_target ct JOIN product p ON p.provider_id=ct.provider_id AND p.gpu_model_id=ct.gpu_model_id WHERE p.product_id=(SELECT pid FROM o) ORDER BY target_id LIMIT 1),
r AS (SELECT run_id FROM collection_run WHERE started_at::date='{d}'),
c AS (INSERT INTO collection_check (run_id,target_id,product_id,offer_id,check_scope,checked_at,disclosure_status,processing_status,scope_completed,deduplication_key)
 SELECT r.run_id,t.target_id,o.pid,o.id,'offer','{d} 01:10+00','public','success',true,'syn-'||o.id||'-{d}' FROM o,t,r RETURNING check_id, offer_id),
ob AS (INSERT INTO price_observation (offer_id,check_id,collected_at,price_certainty,raw_price_text,original_currency,original_time_unit,price_applies_to)
 SELECT offer_id,check_id,'{d} 01:10+00','firm','${hourly:.4f}/hr','USD','hour','instance' FROM c RETURNING observation_id),
pc AS (INSERT INTO price_component (observation_id,component_type,amount,currency,time_unit,applies_to,raw_value) SELECT observation_id,'hourly_rate',{hourly:.4f},'USD','hour','instance','{hourly:.4f}' FROM ob RETURNING component_id, observation_id),
n AS (INSERT INTO price_normalization (observation_id,rule_id,nominal_usd_gpu_hour,effective_usd_gpu_hour,result_status,calculation_inputs,calculated_at)
 SELECT pc.observation_id,(SELECT rule_id FROM normalization_rule WHERE rule_version='v1'),{price:.6f},{price:.6f},'success',jsonb_build_object('component_ids',jsonb_build_array(pc.component_id),'gpu_count',{gpus[model]}),'{d} 01:12+00' FROM pc RETURNING normalization_id)
INSERT INTO krw_conversion (normalization_id,exchange_rate_id,nominal_krw_gpu_hour,effective_krw_gpu_hour,calculated_at)
 SELECT n.normalization_id,e.exchange_rate_id,{price:.6f}*e.rate,{price:.6f}*e.rate,'{d} 01:13+00' FROM n, exchange_rate e WHERE e.reference_date=date '{d}' - 1;""")
out.append("COMMIT;")
open(__import__('sys').argv[1] if len(__import__('sys').argv) > 1 else 'synth.sql', 'w').write("\n".join(out))
print(obs_n)
