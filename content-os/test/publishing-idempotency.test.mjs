import test from "node:test";
import assert from "node:assert/strict";
import { publicationReservationDecision } from "../src/publishing/idempotency.mjs";

test("first publication reserves a new content/destination pair",()=>{
  assert.deepEqual(publicationReservationDecision(null,"job-1"),{reserve:true,mode:"new"});
});

test("a queue redelivery with the same job ID never submits a second post",()=>{
  assert.deepEqual(publicationReservationDecision({status:"submitting",last_job_id:"job-1"},"job-1"),{
    reserve:false,reason:"duplicate_job"
  });
});

test("active, published and uncertain results block a second automatic post",()=>{
  for(const status of ["submitting","processing","published","unknown"]){
    assert.equal(publicationReservationDecision({status,last_job_id:"job-old"},"job-new").reserve,false);
  }
});

test("only failed states require an explicit user retry",()=>{
  for(const status of ["failed","rejected","retry_authorized"]){
    assert.deepEqual(publicationReservationDecision({status,last_job_id:"job-old"},"job-new"),{
      reserve:true,mode:"explicit_retry"
    });
  }
});
