'use strict';

const { expect } = require('chai');
const sinon = require('sinon');
const ApiGatewayCachingPlugin = require('../src/apiGatewayCachingPlugin');
const given = require('./steps/given');

const awsResponse = (statusCode, body, headers = {}) => ({
  response: { statusCode, headers, body: Buffer.from(body) },
});

describe('Configuring caching with Open Serverless v4', () => {
  it('uses the provider region to look up the API, read its stage, and retry a conflicting stage update', async () => {
    const serverless = given.a_serverless_instance()
      .forStage('dev')
      .withApiGatewayCachingConfig()
      .withFunction(given.a_serverless_function('get-cat')
        .withHttpEndpoint('get', '/cat', { enabled: true }));
    const provider = serverless.providers.aws;
    const removedRequest = new Error('provider.request() is no longer available');
    removedRequest.code = 'AWS_SDK_V2_SURFACE_REMOVED';
    provider.request = sinon.stub().throws(removedRequest);

    const handle = sinon.stub();
    handle.onFirstCall().resolves(awsResponse(200, `
      <DescribeStacksResponse>
        <DescribeStacksResult><Stacks><member><Outputs><member>
          <OutputKey>RestApiIdForApigCaching</OutputKey><OutputValue>example-api</OutputValue>
        </member></Outputs></member></Stacks></DescribeStacksResult>
      </DescribeStacksResponse>`));
    handle.onSecondCall().resolves(awsResponse(200, '{}'));
    handle.onThirdCall().resolves(awsResponse(409, '{"message":"Stage update conflict"}', {
      'x-amzn-errortype': 'ConflictException',
    }));
    handle.onCall(3).resolves(awsResponse(200, '{}'));
    provider.getAwsSdkV3Config = async ({ region = 'eu-west-2' }) => ({
      region,
      credentials: { accessKeyId: 'test-key', secretAccessKey: 'test-secret' },
      requestHandler: { handle },
      maxAttempts: 1,
    });

    const plugin = new ApiGatewayCachingPlugin(serverless, {});
    await plugin.hooks['after:deploy:deploy']();

    expect(handle.callCount).to.equal(4);
    const [describeStacks, getStage, updateStage, retryUpdate] = handle.args.map(([request]) => request);
    expect(describeStacks.hostname).to.equal('cloudformation.eu-west-2.amazonaws.com');
    const stackQuery = new URLSearchParams(describeStacks.body);
    expect(stackQuery.get('Action')).to.equal('DescribeStacks');
    expect(stackQuery.get('StackName')).to.equal('serverless-stack-name');
    for (const request of [getStage, updateStage, retryUpdate]) {
      expect(request.hostname).to.equal('apigateway.eu-west-2.amazonaws.com');
      expect(request.path).to.equal('/restapis/example-api/stages/dev');
    }
    expect(getStage.method).to.equal('GET');
    expect(updateStage.method).to.equal('PATCH');
    expect(retryUpdate.method).to.equal('PATCH');
    const decoder = new TextDecoder();
    const updateBody = decoder.decode(updateStage.body);
    expect(decoder.decode(retryUpdate.body)).to.equal(updateBody);
    const { patchOperations } = JSON.parse(updateBody);
    expect(patchOperations).to.deep.include({ op: 'replace', path: '/~1cat/GET/caching/enabled', value: 'true' });
    expect(patchOperations.some(({ path }) => path.includes('/logging/') || path.includes('/metrics/'))).to.be.false;
  });
});
