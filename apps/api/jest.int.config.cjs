/** Integration tests. Need TEST_DATABASE_URL and REDIS_URL; see README. */
module.exports = {
  ...require("./jest.config.cjs"),
  roots: ["<rootDir>/test"],
  testMatch: ["**/*.int-spec.ts"],
  testTimeout: 30_000,
};
