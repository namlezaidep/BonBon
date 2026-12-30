// Test only. AP02 (the real deposit table) is still the owner's decision, so the product keeps every booking without a deposit
// and checkout closed. Tests that must go past checkout mark their car with this model name; any other car keeps the real behaviour.
const {UnapprovedDepositPolicy} = require('../dist/pricing/deposit-policy');

const SYNTHETIC_MODEL = 'Cọc giả lập';
class SyntheticDepositPolicy extends UnapprovedDepositPolicy {
  async resolve(tx, {vehicleId, policies}) {
    const car = await tx.vehicle.findUnique({where: {id: vehicleId}, select: {details: true}});
    if (car?.details?.model !== SYNTHETIC_MODEL || !policies.length) return super.resolve();
    return {amount: '5000000', policyVersionId: policies[0].policyVersionId};
  }
}
module.exports = {SYNTHETIC_MODEL, SyntheticDepositPolicy};
