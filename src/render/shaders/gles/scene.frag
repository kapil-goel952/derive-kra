#version 320 es
precision highp float;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
uniform vec3 uLightDirection;
uniform sampler2D uNoiseTexture;
uniform int uSurfaceKind;
out vec4 FragColor;
void main() {
    if(uSurfaceKind==3) {
        FragColor=vec4(vColor,1.0);
        return;
    }
    float grain=texture(uNoiseTexture,vUv).r;
    float broad=texture(uNoiseTexture,vUv*0.19).r;
    float detail=0.91+grain*0.13+broad*0.06;
    if(uSurfaceKind==1) {
        float leftLane=exp(-pow((vUv.x-0.29)/0.042,2.0));
        float rightLane=exp(-pow((vUv.x-0.71)/0.042,2.0));
        detail*=1.0-0.12*max(leftLane,rightLane);
    }
    vec3 normal=normalize(vNormal);
    float diffuse=max(dot(normal,normalize(-uLightDirection)),0.0);
    float lighting=0.58+0.42*diffuse;
    FragColor=vec4(vColor*detail*lighting,1.0);
}
